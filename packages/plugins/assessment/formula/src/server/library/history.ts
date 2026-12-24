import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { FormulaContent } from '../../content.ts'
import type { RevisionOrigin } from '../../db/entities.ts'
import { query, type Scoped } from '../db.ts'
import {
  FormulaDraftConflict,
  FormulaDraftRevisionNotFound,
  FormulaFunctionArchived,
  FormulaVersionNotFound,
} from '../errors.ts'
import type { Allowance } from './allowance.ts'
import { foundRow, type Authority } from './authority.ts'
import { contentSha256 } from './content.ts'
import {
  contentColumns,
  contentOf,
  draftColumns,
  draftOf,
  functionDetailDto,
  revisionDetailDto,
  revisionViewDto,
  type PageRequest,
  type RestoreSource,
} from './rows.ts'

/**
 * How much of one formula's older draft history is kept.
 *
 * Every content save keeps a whole snapshot, so the history is bounded per
 * formula. Beyond the current draft's own revision and the revision each
 * published version was published from, a formula keeps its newest revisions
 * while they number at most this many and weigh at most this many bytes
 * together; the older ones go with the next revision written to that same
 * formula. Another formula's history is never weighed or touched, however
 * much its author writes elsewhere.
 */
export const KEPT_DRAFT_REVISIONS = 50
export const KEPT_DRAFT_REVISION_BYTES = 4 * 1024 * 1024

/**
 * Lets the oldest of one formula's draft history go once it holds more
 * than it keeps. The caller holds the function row, as every writer of a
 * revision does, so nothing is appended or published meanwhile.
 *
 * The current draft's own revision never goes, whatever its age, and neither
 * does one a version was published from. Everything else is weighed newest
 * first, and whatever lies past the count or the bytes is deleted.
 */
const pruneRevisions = (tenantId: string, functionId: string) =>
  query((k) =>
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
                    sql<number>`octet_length(r.source) + octet_length(r.parameters::text) + octet_length(r.examples::text)`,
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
                      .whereRef('v.draftRevision', '=', 'r.revisionNo'),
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

/**
 * Appends one saved state of a draft, and lets the oldest of that
 * formula's history go if it now holds more than it keeps. The caller
 * holds the function row and has already moved its draft revision here.
 */
export const appendRevision = ({
  content,
  candidate,
  ...revision
}: {
  readonly tenantId: string
  readonly functionId: string
  readonly revisionNo: number
  readonly content: FormulaContent
  readonly savedBy: string
  readonly origin: RevisionOrigin
  readonly sourceVersionId?: string
  readonly sourceDraftRevisionNo?: number
  readonly candidate?: { readonly ref: string; readonly edited: boolean } | undefined
}) =>
  query((k) =>
    k
      .insertInto('FormulaDraftRevision')
      .values({
        ...revision,
        ...contentColumns(content),
        candidateRef: candidate?.ref ?? null,
        candidateEdited: candidate?.edited ?? null,
      })
      .execute(),
  ).pipe(Effect.andThen(pruneRevisions(revision.tenantId, revision.functionId)))

/** the saved states of one draft, each with who saved it and what it was restored from */
const revisionsOf = (k: Scoped, tenantId: string, functionId: string) =>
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

/** a state to put back, read from the immutable row that holds it, and where that is */
const stateAt = Effect.fnUntraced(function* (
  tenantId: string,
  functionId: string,
  from: RestoreSource,
) {
  if (from.kind === 'published-version') {
    const version = yield* query((k) =>
      k
        .selectFrom('FormulaVersion')
        .select(['id', 'language', 'source', 'parameters', 'examples'])
        .where('tenantId', '=', tenantId)
        .where('functionId', '=', functionId)
        .where('versionNo', '=', from.versionNo)
        .executeTakeFirst(),
    )
    if (version === undefined) return yield* new FormulaVersionNotFound()
    return {
      content: contentOf(version),
      where: { origin: 'restored-from-version', sourceVersionId: version.id } as const,
    }
  }
  const revision = yield* query((k) =>
    k
      .selectFrom('FormulaDraftRevision')
      .select(['language', 'source', 'parameters', 'examples'])
      .where('tenantId', '=', tenantId)
      .where('functionId', '=', functionId)
      .where('revisionNo', '=', from.revisionNo)
      .executeTakeFirst(),
  )
  if (revision === undefined) return yield* new FormulaDraftRevisionNotFound()
  return {
    content: contentOf(revision),
    where: { origin: 'restored-from-draft', sourceDraftRevisionNo: from.revisionNo } as const,
  }
})

/** the saved states of a draft: read, and put back */
export const makeHistory = Effect.fnUntraced(function* (
  { authoringRow, heldRow }: Authority,
  { chargeDraftWrite }: Allowance,
) {
  const withDb = yield* withDatabase

  const listDraftRevisions = Effect.fn('FormulaLibrary.listDraftRevisions')(
    function* (functionId: string, page: PageRequest, as: Principal) {
      yield* authoringRow(functionId, as)
      const size = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      const counted = yield* query((k) =>
        k
          .selectFrom('FormulaDraftRevision')
          .where('tenantId', '=', as.tenantId)
          .where('functionId', '=', functionId)
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .executeTakeFirstOrThrow(),
      )
      const total = Number(counted.count)
      const window = pageWindow(pageNumber(page.page), size, total)
      const rows = yield* query((k) =>
        revisionsOf(k, as.tenantId, functionId)
          .orderBy('r.revisionNo', 'desc')
          .limit(size)
          .offset(window.offset)
          .execute(),
      )
      return { items: rows.map(revisionViewDto), total, page: window.page, pageSize: size }
    },
    (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
  )

  const getDraftRevision = Effect.fn('FormulaLibrary.getDraftRevision')(function* (
    functionId: string,
    revisionNo: number,
    as: Principal,
  ) {
    yield* authoringRow(functionId, as)
    const row = yield* query((k) =>
      revisionsOf(k, as.tenantId, functionId)
        .select([
          'r.language as language',
          'r.source as source',
          'r.parameters as parameters',
          'r.examples as examples',
        ])
        .where('r.revisionNo', '=', revisionNo)
        .executeTakeFirst(),
    )
    if (row === undefined) return yield* new FormulaDraftRevisionNotFound()
    return revisionDetailDto(row)
  })

  const restoreDraft = Effect.fn('FormulaLibrary.restoreDraft')(function* (
    functionId: string,
    request: { readonly expectedDraftRevision: number; readonly from: RestoreSource },
    as: Principal,
  ) {
    const { tenantId, userId } = as
    yield* authoringRow(functionId, as)
    yield* chargeDraftWrite(as)
    // read back under the lock, like a save: what it answers is what it wrote
    const restored = yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* heldRow(functionId, as)
          if (locked.archivedAt !== null) return yield* new FormulaFunctionArchived()
          if (locked.draftRevision !== request.expectedDraftRevision) {
            return yield* new FormulaDraftConflict({ draftRevision: locked.draftRevision })
          }
          const { content, where } = yield* stateAt(tenantId, functionId, request.from)
          // putting back exactly what is already there is not a change
          if (contentSha256(content) === contentSha256(draftOf(locked))) {
            return yield* foundRow(tenantId, functionId)
          }
          const revisionNo = locked.draftRevision + 1
          yield* query((k) =>
            k
              .updateTable('FormulaFunction')
              .set({
                ...draftColumns(content),
                draftRevision: revisionNo,
                updatedBy: userId,
                updatedAt: sql`now()`,
              })
              .where('tenantId', '=', tenantId)
              .where('id', '=', functionId)
              .execute(),
          )
          yield* appendRevision({
            tenantId,
            functionId,
            revisionNo,
            content,
            savedBy: userId,
            ...where,
          })
          return yield* foundRow(tenantId, functionId)
        }),
      ),
    )
    return functionDetailDto(restored)
  })

  return { listDraftRevisions, getDraftRevision, restoreDraft }
})
