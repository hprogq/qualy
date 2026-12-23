import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { SOURCE_LIMIT } from '@qualy/sandbox-rpc'
import { sha256Hex } from '../contract-identity.ts'
import { db } from '../db.ts'
import {
  FormulaDraftConflict,
  FormulaDraftRevisionNotFound,
  FormulaFunctionArchived,
  FormulaFunctionNotFound,
  FormulaSourceTooLarge,
  FormulaTestsTooLarge,
  FormulaVersionNotFound,
} from '../errors.ts'
import type { Allowance } from './allowance.ts'
import { foundRow, type Authority } from './authority.ts'
import { TESTS_LIMIT, testsTooLarge } from './limits.ts'
import {
  canonicalJson,
  functionDetailDto,
  revisionViewDto,
  type FormulaTestInput,
  type RestoreSource,
  type RevisionOrigin,
  type RevisionRow,
} from './rows.ts'

/**
 * How much of one formula's older draft history is kept.
 *
 * Every content save keeps a whole snapshot, so the history is bounded per
 * formula. Beyond the current draft's own revision and the revision each
 * published version was published from, a formula keeps its newest revisions
 * while they number at most this many and weigh at most this many bytes of
 * source and examples together; the older ones go with the next revision
 * written to that same formula. Another formula's history is never weighed
 * or touched, however much its author writes elsewhere.
 */
export const KEPT_DRAFT_REVISIONS = 50
export const KEPT_DRAFT_REVISION_BYTES = 4 * 1024 * 1024

/**
 * Lets the oldest of one formula's draft history go once it holds more
 * than it keeps. The caller holds the function row, as every writer of a
 * revision does, so nothing is appended or published meanwhile.
 *
 * Two kinds of revision never go. The current draft's own, whatever its
 * age. And for each published version, the revision it was published
 * from: the newest one holding exactly its source and examples that was
 * saved no later than the publication. Only that one - a restore of the
 * version afterwards holds the same bytes, and keeping every such copy
 * would let restores grow the history without end. Everything else is
 * weighed newest first, and whatever lies past the count or the bytes is
 * deleted. Published versions live in their own table and are never read
 * for deletion, let alone deleted.
 */
const pruneRevisions = (tenantId: string, functionId: string) =>
  db
    .query((k) =>
      k
        .deleteFrom('FormulaDraftRevision')
        .where('tenantId', '=', tenantId)
        .where('functionId', '=', functionId)
        .where('revisionNo', 'in', (outer) =>
          outer
            .selectFrom(
              outer
                .selectFrom('FormulaDraftRevision as r')
                .innerJoin('FormulaFunction as f', (join) =>
                  join.onRef('f.tenantId', '=', 'r.tenantId').onRef('f.id', '=', 'r.functionId'),
                )
                // The aliases below name no property of the revision table
                // on purpose: a derived table's columns are read back
                // through its source table's mapping, and `revisionNo` would
                // come back as a column the derived table does not have.
                .select((eb) => [
                  'r.revisionNo as prunableNo',
                  eb.fn
                    .agg<number>('row_number')
                    .over((over) => over.orderBy('r.revisionNo', 'desc'))
                    .as('newerCount'),
                  eb.fn
                    .sum<number>(
                      sql<number>`octet_length(r.source_ts) + octet_length(r.tests::text)`,
                    )
                    .over((over) => over.orderBy('r.revisionNo', 'desc'))
                    .as('newerBytes'),
                ])
                .where('r.tenantId', '=', tenantId)
                .where('r.functionId', '=', functionId)
                .whereRef('r.revisionNo', '<', 'f.draftRevision')
                .where((eb) =>
                  eb.not(
                    eb.exists(
                      eb
                        .selectFrom('FormulaVersion as v')
                        .select('v.id')
                        .whereRef('v.tenantId', '=', 'r.tenantId')
                        .whereRef('v.functionId', '=', 'r.functionId')
                        .whereRef('v.sourceSha256', '=', 'r.sourceSha256')
                        .whereRef('v.tests', '=', 'r.tests')
                        .whereRef('r.savedAt', '<=', 'v.publishedAt')
                        .where((later) =>
                          later.not(
                            later.exists(
                              later
                                .selectFrom('FormulaDraftRevision as n')
                                .select('n.id')
                                .whereRef('n.tenantId', '=', 'r.tenantId')
                                .whereRef('n.functionId', '=', 'r.functionId')
                                .whereRef('n.revisionNo', '>', 'r.revisionNo')
                                .whereRef('n.savedAt', '<=', 'v.publishedAt')
                                .whereRef('n.sourceSha256', '=', 'v.sourceSha256')
                                .whereRef('n.tests', '=', 'v.tests'),
                            ),
                          ),
                        ),
                    ),
                  ),
                )
                .as('held'),
            )
            .select('held.prunableNo')
            .where((eb) =>
              eb.or([
                eb('held.newerCount', '>', KEPT_DRAFT_REVISIONS),
                eb('held.newerBytes', '>', KEPT_DRAFT_REVISION_BYTES),
              ]),
            ),
        )
        .execute(),
    )
    .pipe(Effect.orDie, Effect.asVoid)

/**
 * Appends one saved state of a draft, and lets the oldest of that
 * formula's history go if it now holds more than it keeps. The caller
 * holds the function row and has already moved its draft revision here.
 */
export const appendRevision = (input: {
  readonly tenantId: string
  readonly functionId: string
  readonly revisionNo: number
  readonly sourceTs: string
  readonly tests: readonly unknown[]
  readonly savedBy: string
  readonly origin: RevisionOrigin
  readonly sourceVersionId?: string
  readonly sourceDraftRevisionNo?: number
  readonly candidate?: { readonly ref: string; readonly edited: boolean }
}) =>
  db
    .query((k) =>
      k
        .insertInto('FormulaDraftRevision')
        .values({
          tenantId: input.tenantId,
          functionId: input.functionId,
          revisionNo: input.revisionNo,
          sourceTs: input.sourceTs,
          tests: sql`${JSON.stringify(input.tests)}::jsonb`,
          sourceSha256: sha256Hex(input.sourceTs),
          savedBy: input.savedBy,
          origin: input.origin,
          sourceVersionId: input.sourceVersionId ?? null,
          sourceDraftRevisionNo: input.sourceDraftRevisionNo ?? null,
          candidateRef: input.candidate?.ref ?? null,
          candidateEdited: input.candidate?.edited ?? null,
        } as never)
        .execute(),
    )
    .pipe(Effect.orDie, Effect.andThen(pruneRevisions(input.tenantId, input.functionId)))

/** the saved states of a draft: read, and put back */
export const makeHistory = Effect.fnUntraced(function* (
  { holdAuthor, authoringRow }: Authority,
  { chargeDraftWrite }: Allowance,
) {
  const withDb = yield* withDatabase

  const listDraftRevisions = Effect.fn('FormulaLibrary.listDraftRevisions')(
    function* (
      tenantId: string,
      functionId: string,
      page: { page?: string; limit?: string },
      as: Principal,
    ) {
      yield* authoringRow(tenantId, functionId, as)
      const size = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      const counted = yield* db
        .query((k) =>
          k
            .selectFrom('FormulaDraftRevision')
            .where('tenantId', '=', tenantId)
            .where('functionId', '=', functionId)
            .select((eb) => eb.fn.countAll<string>().as('count'))
            .executeTakeFirstOrThrow(),
        )
        .pipe(Effect.orDie)
      const total = Number(counted.count)
      const window = pageWindow(pageNumber(page.page), size, total)
      const rows = yield* db
        .query((k) => {
          const query = k
            .selectFrom('FormulaDraftRevision as r')
            .leftJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.savedBy'),
            )
            .leftJoin('FormulaVersion as v', (join) =>
              join.onRef('v.tenantId', '=', 'r.tenantId').onRef('v.id', '=', 'r.sourceVersionId'),
            )
            .select([
              'r.revisionNo as revisionNo',
              'r.origin as origin',
              'r.sourceSha256 as sourceSha256',
              'r.savedBy as savedBy',
              'u.displayName as savedByName',
              'r.savedAt as savedAt',
              'v.versionNo as sourceVersionNo',
              'v.releaseName as sourceReleaseName',
              'r.sourceDraftRevisionNo as sourceDraftRevisionNo',
              'r.candidateRef as candidateRef',
              'r.candidateEdited as candidateEdited',
            ])
            .where('r.tenantId', '=', tenantId)
            .where('r.functionId', '=', functionId)
          return query.orderBy('r.revisionNo', 'desc').limit(size).offset(window.offset).execute()
        })
        .pipe(Effect.orDie)
      return {
        items: (rows as unknown as RevisionRow[]).map(revisionViewDto),
        total,
        page: window.page,
        pageSize: size,
      }
    },
    (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
  )

  const getDraftRevision = Effect.fn('FormulaLibrary.getDraftRevision')(function* (
    tenantId: string,
    functionId: string,
    revisionNo: number,
    as: Principal,
  ) {
    yield* authoringRow(tenantId, functionId, as)
    const row = yield* db
      .query((k) =>
        k
          .selectFrom('FormulaDraftRevision as r')
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.savedBy'),
          )
          .leftJoin('FormulaVersion as v', (join) =>
            join.onRef('v.tenantId', '=', 'r.tenantId').onRef('v.id', '=', 'r.sourceVersionId'),
          )
          .select([
            'r.revisionNo as revisionNo',
            'r.origin as origin',
            'r.sourceSha256 as sourceSha256',
            'r.savedBy as savedBy',
            'u.displayName as savedByName',
            'r.savedAt as savedAt',
            'v.versionNo as sourceVersionNo',
            'v.releaseName as sourceReleaseName',
            'r.sourceDraftRevisionNo as sourceDraftRevisionNo',
            'r.candidateRef as candidateRef',
            'r.candidateEdited as candidateEdited',
            'r.sourceTs as sourceTs',
            'r.tests as tests',
          ])
          .where('r.tenantId', '=', tenantId)
          .where('r.functionId', '=', functionId)
          .where('r.revisionNo', '=', revisionNo)
          .executeTakeFirst(),
      )
      .pipe(Effect.orDie)
    if (row === undefined) return yield* new FormulaDraftRevisionNotFound()
    const found = row as unknown as RevisionRow & {
      sourceTs: string
      tests: readonly FormulaTestInput[]
    }
    return { ...revisionViewDto(found), sourceTs: found.sourceTs, tests: found.tests }
  })

  const restoreDraft = Effect.fn('FormulaLibrary.restoreDraft')(function* (
    tenantId: string,
    functionId: string,
    request: { readonly expectedDraftRevision: number; readonly from: RestoreSource },
    as: Principal,
  ) {
    yield* authoringRow(tenantId, functionId, as)
    yield* chargeDraftWrite(as)
    // read back under the lock, like a save: what it answers is what it wrote
    const restored = yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* holdAuthor(as)
          const locked = yield* db
            .query((k) =>
              k
                .selectFrom('FormulaFunction')
                .select(['draftSourceTs', 'draftTests', 'draftRevision', 'archivedAt'])
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .forUpdate()
                .executeTakeFirst(),
            )
            .pipe(Effect.orDie)
          if (locked === undefined) return yield* new FormulaFunctionNotFound()
          if (locked.archivedAt !== null) return yield* new FormulaFunctionArchived()
          if (Number(locked.draftRevision) !== request.expectedDraftRevision)
            return yield* new FormulaDraftConflict({ draftRevision: Number(locked.draftRevision) })
          // the state put back is read here, from the immutable row itself:
          // what the new revision says it came from is what it holds
          const from = request.from
          const source =
            from.kind === 'published-version'
              ? yield* db
                  .query((k) =>
                    k
                      .selectFrom('FormulaVersion')
                      .select(['id', 'sourceTs', 'tests'])
                      .where('tenantId', '=', tenantId)
                      .where('functionId', '=', functionId)
                      .where('versionNo', '=', from.versionNo)
                      .executeTakeFirst(),
                  )
                  .pipe(
                    Effect.orDie,
                    Effect.flatMap((found) =>
                      found === undefined
                        ? Effect.fail(new FormulaVersionNotFound())
                        : Effect.succeed({
                            sourceTs: found.sourceTs,
                            tests: found.tests,
                            provenance: { sourceVersionId: found.id },
                            origin: 'restored-from-version' as const,
                          }),
                    ),
                  )
              : yield* db
                  .query((k) =>
                    k
                      .selectFrom('FormulaDraftRevision')
                      .select(['sourceTs', 'tests'])
                      .where('tenantId', '=', tenantId)
                      .where('functionId', '=', functionId)
                      .where('revisionNo', '=', from.revisionNo)
                      .executeTakeFirst(),
                  )
                  .pipe(
                    Effect.orDie,
                    Effect.flatMap((found) =>
                      found === undefined
                        ? Effect.fail(new FormulaDraftRevisionNotFound())
                        : Effect.succeed({
                            sourceTs: found.sourceTs,
                            tests: found.tests,
                            provenance: { sourceDraftRevisionNo: from.revisionNo },
                            origin: 'restored-from-draft' as const,
                          }),
                    ),
                  )
          // the ceiling drafts are held to today, whatever a publication was
          // once allowed
          if (Buffer.byteLength(source.sourceTs, 'utf8') > SOURCE_LIMIT)
            return yield* new FormulaSourceTooLarge({ limit: SOURCE_LIMIT })
          if (testsTooLarge(source.tests))
            return yield* new FormulaTestsTooLarge({ limit: TESTS_LIMIT })
          // putting back exactly what is already there is not a change
          if (
            source.sourceTs === locked.draftSourceTs &&
            canonicalJson(source.tests) === canonicalJson(locked.draftTests)
          )
            return yield* foundRow(tenantId, functionId)
          const revisionNo = request.expectedDraftRevision + 1
          yield* db
            .query((k) =>
              k
                .updateTable('FormulaFunction')
                .set({
                  draftSourceTs: source.sourceTs,
                  draftTests: sql`${JSON.stringify(source.tests)}::jsonb`,
                  draftRevision: revisionNo,
                  updatedBy: as.userId,
                  updatedAt: sql`now()`,
                })
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .execute(),
            )
            .pipe(Effect.orDie)
          yield* appendRevision({
            tenantId,
            functionId,
            revisionNo,
            sourceTs: source.sourceTs,
            tests: source.tests,
            savedBy: as.userId,
            origin: source.origin,
            ...source.provenance,
          })
          return yield* foundRow(tenantId, functionId)
        }),
      ),
    )
    return functionDetailDto(restored)
  })

  return { listDraftRevisions, getDraftRevision, restoreDraft }
})
