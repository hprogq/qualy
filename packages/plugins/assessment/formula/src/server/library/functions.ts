import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { likeContains, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { SOURCE_LIMIT } from '@qualy/sandbox-rpc'
import {
  FormulaFunctionArchived as FormulaFunctionArchivedAction,
  FormulaFunctionCreated,
  FormulaFunctionDeleted,
  FormulaFunctionDetailsChanged,
  FormulaFunctionRestored,
} from '../../actions.ts'
import { db } from '../db.ts'
import {
  FormulaDetailsConflict,
  FormulaDraftConflict,
  FormulaFunctionArchived,
  FormulaFunctionNotFound,
  FormulaFunctionPublished,
  FormulaSourceTooLarge,
  FormulaTestsTooLarge,
} from '../errors.ts'
import type { Allowance } from './allowance.ts'
import { actorOf, foundRow, latestOf, type Authority } from './authority.ts'
import { appendRevision } from './history.ts'
import { TESTS_LIMIT, testsTooLarge } from './limits.ts'
import {
  canonicalJson,
  functionDetailDto,
  functionDto,
  type FormulaTestInput,
  type FunctionRow,
} from './rows.ts'

/** a person's own formulas, and the draft each of them holds */
export const makeFunctions = Effect.fnUntraced(function* (
  { requireAuthor, holdAuthor, authoringRow }: Authority,
  { chargeDraftWrite }: Allowance,
) {
  const withDb = yield* withDatabase
  const audit = yield* Audit

  const listFunctions = Effect.fn('FormulaLibrary.listFunctions')(
    function* (
      tenantId: string,
      page: { page?: string; limit?: string; search?: string },
      as: Principal,
    ) {
      yield* requireAuthor(as)
      const size = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      const matching = (k: Parameters<Parameters<typeof db.query>[0]>[0]) => {
        let query = k
          .selectFrom('FormulaFunction')
          .where('FormulaFunction.tenantId', '=', tenantId)
          .where('FormulaFunction.createdBy', '=', as.userId)
        if (page.search?.trim())
          query = query.where('FormulaFunction.name', 'ilike', likeContains(page.search.trim()))
        return query
      }
      const counted = yield* db
        .query((k) =>
          matching(k)
            .select((eb) => eb.fn.countAll<string>().as('count'))
            .executeTakeFirstOrThrow(),
        )
        .pipe(Effect.orDie)
      const total = Number(counted.count)
      const window = pageWindow(pageNumber(page.page), size, total)
      const rows = yield* db
        .query((k) =>
          matching(k)
            .select([
              'FormulaFunction.id',
              'FormulaFunction.name',
              'FormulaFunction.description',
              'FormulaFunction.createdBy',
              'FormulaFunction.draftRevision',
              'FormulaFunction.detailsRevision',
              'FormulaFunction.archivedAt',
              'FormulaFunction.updatedAt',
            ])
            .select(latestOf)
            .orderBy('FormulaFunction.updatedAt', 'desc')
            .orderBy('FormulaFunction.id', 'desc')
            .limit(size)
            .offset(window.offset)
            .execute(),
        )
        .pipe(Effect.orDie)
      return {
        items: (rows as unknown as FunctionRow[]).map(functionDto),
        total,
        page: window.page,
        pageSize: size,
      }
    },
    (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
  )

  const createFunction = Effect.fn('FormulaLibrary.createFunction')(function* (
    tenantId: string,
    input: { name: string; description?: string; draftSourceTs?: string },
    as: Principal,
    tests: readonly FormulaTestInput[] = [],
  ) {
    yield* requireAuthor(as)
    // the byte gate is a service invariant, identical at create, update and
    // compile - the api's character-length check is not a byte check.
    // Nothing is written in for the author: a formula that runs is a scoring
    // decision, and a new one has made none yet.
    const seed = input.draftSourceTs ?? ''
    if (Buffer.byteLength(seed, 'utf8') > SOURCE_LIMIT)
      return yield* new FormulaSourceTooLarge({ limit: SOURCE_LIMIT })
    yield* chargeDraftWrite(as)
    const created = yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* holdAuthor(as)
          const row = yield* db
            .query((k) =>
              k
                .insertInto('FormulaFunction')
                .values({
                  tenantId,
                  name: input.name,
                  description: input.description ?? null,
                  draftSourceTs: seed,
                  draftTests: sql`${JSON.stringify(tests)}::jsonb`,
                  createdBy: as.userId,
                  updatedBy: as.userId,
                })
                .returning('id')
                .executeTakeFirstOrThrow(),
            )
            .pipe(Effect.orDie)
          yield* appendRevision({
            tenantId,
            functionId: row.id,
            revisionNo: 1,
            sourceTs: seed,
            tests,
            savedBy: as.userId,
            origin: 'created',
          })
          // in the transaction on purpose: an auditable write commits with
          // its audit event or not at all (the audit contract's invariant)
          yield* audit.record(FormulaFunctionCreated, {
            tenantId,
            actor: actorOf(as),
            target: { id: row.id, label: input.name },
            details: {},
          })
          return row
        }),
      ),
    )
    const row = yield* foundRow(tenantId, created.id).pipe(Effect.orDie)
    return functionDetailDto(row)
  })

  const getFunction = Effect.fn('FormulaLibrary.getFunction')(function* (
    tenantId: string,
    functionId: string,
    as: Principal,
  ) {
    const row = yield* authoringRow(tenantId, functionId, as)
    const counted = yield* db
      .query((k) =>
        k
          .selectFrom('FormulaVersion')
          .where('tenantId', '=', tenantId)
          .where('functionId', '=', functionId)
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .executeTakeFirstOrThrow(),
      )
      .pipe(Effect.orDie)
    // Where this draft was forked from, if it was - read as this function's
    // own history rather than as a template. A withdrawn offer must not
    // disturb somebody's copy, so nothing here asks whether the source is
    // still discoverable; the version number comes off the source row,
    // which publication makes permanent.
    const copiedFrom =
      row.copiedFromVersionId === null
        ? null
        : yield* db
            .query((k) =>
              k
                .selectFrom('FormulaVersion as v')
                .innerJoin('FormulaFunction as f', (join) =>
                  join.onRef('f.tenantId', '=', 'v.tenantId').onRef('f.id', '=', 'v.functionId'),
                )
                .select([
                  'v.id as id',
                  'v.versionNo as versionNo',
                  'v.releaseName as releaseName',
                  'f.name as functionName',
                ])
                .where('v.tenantId', '=', tenantId)
                .where('v.id', '=', row.copiedFromVersionId as string)
                .executeTakeFirst(),
            )
            .pipe(
              Effect.orDie,
              Effect.map((source) => {
                const found = source
                return found === undefined
                  ? null
                  : {
                      versionId: found.id,
                      versionNo: Number(found.versionNo),
                      functionName: found.functionName,
                      releaseName: found.releaseName,
                    }
              }),
            )
    return {
      function: functionDetailDto(row),
      versionCount: Number(counted.count),
      copiedFrom,
    }
  })

  const updateDraft = Effect.fn('FormulaLibrary.updateDraft')(function* (
    tenantId: string,
    functionId: string,
    patch: {
      expectedDraftRevision: number
      expectedDetailsRevision?: number
      name?: string
      description?: string | null
      draftSourceTs?: string
      draftTests?: readonly FormulaTestInput[]
      /** a neighbour's candidate this save applies, and whether the author changed it first */
      candidate?: { readonly ref: string; readonly edited: boolean }
    },
    as: Principal,
  ) {
    const row = yield* authoringRow(tenantId, functionId, as)
    if (row.archivedAt !== null) return yield* new FormulaFunctionArchived()
    if (
      patch.draftSourceTs !== undefined &&
      Buffer.byteLength(patch.draftSourceTs, 'utf8') > SOURCE_LIMIT
    )
      return yield* new FormulaSourceTooLarge({ limit: SOURCE_LIMIT })
    if (patch.draftTests !== undefined && testsTooLarge(patch.draftTests))
      return yield* new FormulaTestsTooLarge({ limit: TESTS_LIMIT })
    // a patch that names no field changes nothing: no revision, no audit
    // event to explain later
    if (
      patch.name === undefined &&
      patch.description === undefined &&
      patch.draftSourceTs === undefined &&
      patch.draftTests === undefined
    )
      return functionDetailDto(row)
    if (patch.draftSourceTs !== undefined || patch.draftTests !== undefined)
      yield* chargeDraftWrite(as)
    // What a save answers with is read in its own transaction, under the
    // lock it took: read afterwards, it could be another window's save
    // that landed in between, and a publish made on the strength of that
    // answer would freeze bytes this author never saw.
    const saved = yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* holdAuthor(as)
          const locked = yield* db
            .query((k) =>
              k
                .selectFrom('FormulaFunction')
                .select([
                  'name',
                  'description',
                  'draftSourceTs',
                  'draftTests',
                  'draftRevision',
                  'detailsRevision',
                  'createdBy',
                  'archivedAt',
                ])
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .forUpdate()
                .executeTakeFirst(),
            )
            .pipe(Effect.orDie)
          if (locked === undefined || locked.createdBy !== as.userId)
            return yield* new FormulaFunctionNotFound()
          // judged under the lock: the read above ran before this transaction,
          // and a concurrent archive or save between the two must not see its
          // draft edited
          if (locked.archivedAt !== null) return yield* new FormulaFunctionArchived()
          if (Number(locked.draftRevision) !== patch.expectedDraftRevision)
            return yield* new FormulaDraftConflict({ draftRevision: Number(locked.draftRevision) })
          // A revision is a change to what could be published - the source or
          // the examples - and nothing else. A save that repeats them, or only
          // renames the formula, moves no revision and leaves no snapshot of
          // a state that already has one.
          const sourceTs =
            patch.draftSourceTs !== undefined && patch.draftSourceTs !== locked.draftSourceTs
              ? patch.draftSourceTs
              : undefined
          const tests =
            patch.draftTests !== undefined &&
            canonicalJson(patch.draftTests) !== canonicalJson(locked.draftTests)
              ? patch.draftTests
              : undefined
          const name =
            patch.name !== undefined && patch.name !== locked.name ? patch.name : undefined
          const description =
            patch.description !== undefined && patch.description !== locked.description
              ? patch.description
              : undefined
          const content = sourceTs !== undefined || tests !== undefined
          // the snapshot a content save appends holds the examples too, and a
          // draft written before they had a ceiling may still carry more
          if (content && tests === undefined && testsTooLarge(locked.draftTests))
            return yield* new FormulaTestsTooLarge({ limit: TESTS_LIMIT })
          if (!content && name === undefined && description === undefined)
            return yield* foundRow(tenantId, functionId)
          const revisionNo = patch.expectedDraftRevision + (content ? 1 : 0)
          // The words have their own token. A rename moves no draft revision,
          // so two windows that each read revision 8 - one renaming, one
          // rewriting the description - would both be accepted against it and
          // the later save would drop the earlier one's words without either
          // author seeing anything.
          const details = name !== undefined || description !== undefined
          const detailsNow = Number(locked.detailsRevision ?? 1)
          if (details && patch.expectedDetailsRevision !== detailsNow) {
            return yield* new FormulaDetailsConflict({ detailsRevision: detailsNow })
          }
          yield* db
            .query((k) =>
              k
                .updateTable('FormulaFunction')
                .set({
                  ...(name === undefined ? {} : { name }),
                  ...(description === undefined ? {} : { description }),
                  ...(sourceTs === undefined ? {} : { draftSourceTs: sourceTs }),
                  ...(tests === undefined
                    ? {}
                    : { draftTests: sql`${JSON.stringify(tests)}::jsonb` }),
                  draftRevision: revisionNo,
                  ...(details ? { detailsRevision: detailsNow + 1 } : {}),
                  updatedBy: as.userId,
                  updatedAt: sql`now()`,
                })
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .execute(),
            )
            .pipe(Effect.orDie)
          // the draft's own history is the revision row; nothing about a save
          // goes to the audit trail twice
          if (content) {
            yield* appendRevision({
              tenantId,
              functionId,
              revisionNo,
              sourceTs: sourceTs ?? locked.draftSourceTs,
              tests: tests ?? locked.draftTests,
              savedBy: as.userId,
              origin: 'saved',
              ...(patch.candidate === undefined ? {} : { candidate: patch.candidate }),
            })
          }
          // what a formula is called leaves no trace of its own, so a rename
          // is recorded; with the mutation, or not at all
          if (name !== undefined || description !== undefined) {
            yield* audit.record(FormulaFunctionDetailsChanged, {
              tenantId,
              actor: actorOf(as),
              target: { id: functionId, label: name ?? locked.name },
              details: {
                ...(name === undefined ? {} : { name: { from: locked.name, to: name } }),
                descriptionChanged: description !== undefined,
              },
            })
          }
          return yield* foundRow(tenantId, functionId)
        }),
      ),
    )
    return functionDetailDto(saved)
  })

  const setStatus = Effect.fn('FormulaLibrary.setStatus')(function* (
    tenantId: string,
    functionId: string,
    status: 'active' | 'archived',
    as: Principal,
  ) {
    const row = yield* authoringRow(tenantId, functionId, as)
    const willArchive = status === 'archived'
    if ((row.archivedAt !== null) === willArchive) return functionDetailDto(row)
    // read back under the lock, like a save: what it answers is what it did
    const fresh = yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* holdAuthor(as)
          yield* db
            .query((k) =>
              k
                .updateTable('FormulaFunction')
                .set({
                  archivedAt: willArchive ? sql`now()` : null,
                  updatedBy: as.userId,
                  updatedAt: sql`now()`,
                })
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .execute(),
            )
            .pipe(Effect.orDie)
          yield* audit.record(
            willArchive ? FormulaFunctionArchivedAction : FormulaFunctionRestored,
            {
              tenantId,
              actor: actorOf(as),
              target: { id: functionId, label: row.name },
              details: {},
            },
          )
          return yield* foundRow(tenantId, functionId)
        }),
      ),
    )
    return functionDetailDto(fresh)
  })

  /**
   * Deleting a formula nobody has published, under the same discipline a
   * publication takes.
   *
   * It is the one destructive thing an author can do here - the row goes and
   * its whole draft history goes with it - and it used to be the one write
   * that asked for no preconditions. Two things followed from that. A tab
   * left open on revision 7 could delete the work a second tab had just
   * saved as revision 8, and neither of them would ever know. And the check
   * for a publication was read without holding the function, so a publish
   * committing between that read and the delete turned the foreign key that
   * exists to protect published versions into a defect rather than the
   * refusal it is there to produce.
   *
   * So the function is held first, everything is asked again under it, and
   * the revision the caller was looking at has to still be the one that is
   * current. Publish and delete then serialize against each other: whichever
   * takes the lock second wakes up to a world the first one already decided.
   */
  const deleteFunction = Effect.fn('FormulaLibrary.deleteFunction')(function* (
    tenantId: string,
    functionId: string,
    expectedDraftRevision: number,
    as: Principal,
  ) {
    yield* authoringRow(tenantId, functionId, as)
    yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* holdAuthor(as)
          const locked = yield* db
            .query((k) =>
              k
                .selectFrom('FormulaFunction')
                .select(['name', 'draftRevision', 'createdBy'])
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .forUpdate()
                .executeTakeFirst(),
            )
            .pipe(Effect.orDie)
          if (locked === undefined) return yield* new FormulaFunctionNotFound()
          // asked again under the lock, as publishing does: authorship cannot
          // have moved, but the CAPABILITY can have been taken away while
          // this request was in flight
          yield* requireAuthor(as)
          if (locked.createdBy !== as.userId) return yield* new FormulaFunctionNotFound()
          if (Number(locked.draftRevision) !== expectedDraftRevision) {
            return yield* new FormulaDraftConflict({ draftRevision: Number(locked.draftRevision) })
          }
          const published = yield* db
            .query((k) =>
              k
                .selectFrom('FormulaVersion')
                .select('id')
                .where('tenantId', '=', tenantId)
                .where('functionId', '=', functionId)
                .limit(1)
                .executeTakeFirst(),
            )
            .pipe(Effect.orDie)
          if (published !== undefined) return yield* new FormulaFunctionPublished()
          yield* db
            .query((k) =>
              k
                .deleteFrom('FormulaFunction')
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .execute(),
            )
            .pipe(Effect.orDie)
          yield* audit.record(FormulaFunctionDeleted, {
            tenantId,
            actor: actorOf(as),
            target: { id: functionId, label: locked.name },
            details: {},
          })
        }),
      ),
    )
    return { deleted: true }
  })

  return { listFunctions, createFunction, getFunction, updateDraft, setStatus, deleteFunction }
})
