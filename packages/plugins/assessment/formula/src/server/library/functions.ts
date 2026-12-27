import { Effect } from 'effect'
import { sql, type ExpressionBuilder } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { likeContains, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import {
  FormulaFunctionArchived as FormulaFunctionArchivedAction,
  FormulaFunctionCreated,
  FormulaFunctionDeleted,
  FormulaFunctionDetailsChanged,
  FormulaFunctionRestored,
} from '../../actions.ts'
import type { FormulaContent } from '../../content.ts'
import { FormulaLanguages } from '../../language/plugin.ts'
import { query, type Schema, type Scoped } from '../db.ts'
import {
  FormulaDetailsConflict,
  FormulaDraftConflict,
  FormulaFunctionArchived,
  FormulaFunctionPublished,
  FormulaLanguageMissing,
} from '../errors.ts'
import type { Allowance } from './allowance.ts'
import { actorOf, aheadOf, foundRow, latestOf, type Authority } from './authority.ts'
import { contentSha256, readContent, type GivenContent } from './content.ts'
import { appendRevision } from './history.ts'
import { draftColumns, draftOf, functionDetailDto, listedDto, type PageRequest } from './rows.ts'
import type { Uses } from './uses.ts'
import { namesParameter } from './search.ts'

/** what a save changes; what it does not name stays as it is */
export interface DraftPatch {
  readonly expectedDraftRevision: number
  /** read with the name and the description, and sent along with either */
  readonly expectedDetailsRevision?: number | undefined
  readonly name?: string | undefined
  readonly description?: string | null | undefined
  /** the whole of it, in the language it is written in already */
  readonly draft?: Omit<GivenContent, 'language'> | undefined
}

/** as many questions as a row has room to name */
const USES_NAMED = 6

/** a formula's name, what is said about it, or a parameter by either of its names */
const speaksOf = (eb: ExpressionBuilder<Schema, 'FormulaFunction'>, like: string) =>
  eb.or([
    eb('FormulaFunction.name', 'ilike', like),
    eb('FormulaFunction.description', 'ilike', like),
    namesParameter(sql.ref('assessment_formula_functions.draft_parameters'), like),
  ])

/** the versions of these formulas, by the formula */
const versionIdsOf = (tenantId: string, functionIds: readonly string[]) =>
  (functionIds.length === 0
    ? Effect.succeed([])
    : query((k) =>
        k
          .selectFrom('FormulaVersion')
          .select(['id', 'functionId'])
          .where('tenantId', '=', tenantId)
          .where('functionId', 'in', functionIds)
          .execute(),
      )
  ).pipe(
    Effect.map((rows) => {
      const byFunction = new Map<string, string[]>()
      for (const { id, functionId } of rows) {
        byFunction.set(functionId, [...(byFunction.get(functionId) ?? []), id])
      }
      return byFunction
    }),
  )

/** a person's own formulas, and the draft each of them holds */
export const makeFunctions = Effect.fnUntraced(function* (
  { requireAuthor, holdAuthor, authoringRow, heldRow }: Authority,
  { chargeDraftWrite }: Allowance,
  { usesOf }: Uses,
) {
  const withDb = yield* withDatabase
  const audit = yield* Audit
  const languages = yield* FormulaLanguages

  const listFunctions = Effect.fn('FormulaLibrary.listFunctions')(
    function* (
      page: PageRequest & {
        readonly search?: string | undefined
        readonly status?: 'active' | 'archived' | undefined
      },
      as: Principal,
    ) {
      yield* requireAuthor(as)
      const size = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      const search = page.search?.trim() ?? ''
      const matching = (k: Scoped) => {
        const own = k
          .selectFrom('FormulaFunction')
          .where('FormulaFunction.tenantId', '=', as.tenantId)
          .where('FormulaFunction.createdBy', '=', as.userId)
          .$if(page.status !== undefined, (all) =>
            all.where(
              'FormulaFunction.archivedAt',
              page.status === 'archived' ? 'is not' : 'is',
              null,
            ),
          )
        return search === '' ? own : own.where((eb) => speaksOf(eb, likeContains(search)))
      }
      const counted = yield* query((k) =>
        matching(k)
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .executeTakeFirstOrThrow(),
      )
      const total = Number(counted.count)
      const window = pageWindow(pageNumber(page.page), size, total)
      const rows = yield* query((k) =>
        matching(k)
          .select([
            'FormulaFunction.id',
            'FormulaFunction.name',
            'FormulaFunction.description',
            'FormulaFunction.createdBy',
            'FormulaFunction.copiedFromVersionId',
            'FormulaFunction.draftRevision',
            'FormulaFunction.detailsRevision',
            'FormulaFunction.archivedAt',
            'FormulaFunction.updatedAt',
            'FormulaFunction.draftParameters',
          ])
          .select(latestOf)
          .select(aheadOf)
          .orderBy('FormulaFunction.updatedAt', 'desc')
          .orderBy('FormulaFunction.id', 'desc')
          .limit(size)
          .offset(window.offset)
          .execute(),
      )
      const versions = yield* versionIdsOf(
        as.tenantId,
        rows.map(({ id }) => id),
      )
      const uses = yield* usesOf(as, [...versions.values()].flat())
      return {
        items: rows.map((row) => {
          const ids = versions.get(row.id) ?? []
          return {
            ...listedDto(row),
            uses: {
              count: uses.countOf(ids),
              // the same question of another round goes by the same name
              names: [...new Set(uses.of(ids).map(({ item }) => item.title))].slice(0, USES_NAMED),
            },
          }
        }),
        total,
        page: window.page,
        pageSize: size,
      }
    },
    (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
  )

  /** `content` is an empty one, or has been read; see `readContent` */
  const createFunction = Effect.fn('FormulaLibrary.createFunction')(function* (
    given: {
      readonly name: string
      readonly description?: string | undefined
      readonly content: FormulaContent
    },
    as: Principal,
  ) {
    const { tenantId, userId } = as
    const { content } = given
    yield* requireAuthor(as)
    if (!languages.has(content.language)) {
      return yield* new FormulaLanguageMissing({ language: content.language })
    }
    yield* chargeDraftWrite(as)
    const created = yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* holdAuthor(as)
          const { id } = yield* query((k) =>
            k
              .insertInto('FormulaFunction')
              .values({
                tenantId,
                name: given.name,
                description: given.description ?? null,
                ...draftColumns(content),
                createdBy: userId,
                updatedBy: userId,
              })
              .returning('id')
              .executeTakeFirstOrThrow(),
          )
          yield* appendRevision({
            tenantId,
            functionId: id,
            revisionNo: 1,
            content,
            savedBy: userId,
            origin: 'created',
          })
          // in the transaction on purpose: an auditable write commits with
          // its audit event or not at all (the audit contract's invariant)
          yield* audit.record(FormulaFunctionCreated, {
            tenantId,
            actor: actorOf(as),
            target: { id, label: given.name },
            details: {},
          })
          return yield* foundRow(tenantId, id).pipe(Effect.orDie)
        }),
      ),
    )
    return functionDetailDto(created)
  })

  /**
   * Where a draft was forked from, read as its own history rather than as a
   * template. A withdrawn offer must not disturb somebody's copy, so nothing
   * here asks whether the source is still discoverable; the version number
   * comes off the source row, which publication makes permanent.
   */
  const copiedFrom = Effect.fnUntraced(function* (tenantId: string, versionId: string) {
    const source = yield* query((k) =>
      k
        .selectFrom('FormulaVersion as v')
        .innerJoin('FormulaFunction as f', (join) =>
          join.onRef('f.tenantId', '=', 'v.tenantId').onRef('f.id', '=', 'v.functionId'),
        )
        .select([
          'v.id as versionId',
          'v.versionNo as versionNo',
          'f.name as functionName',
          'v.releaseName as releaseName',
        ])
        .where('v.tenantId', '=', tenantId)
        .where('v.id', '=', versionId)
        .executeTakeFirst(),
    )
    return source ?? null
  })

  const getFunction = Effect.fn('FormulaLibrary.getFunction')(function* (
    functionId: string,
    as: Principal,
  ) {
    const row = yield* authoringRow(functionId, as)
    const counted = yield* query((k) =>
      k
        .selectFrom('FormulaVersion')
        .where('tenantId', '=', as.tenantId)
        .where('functionId', '=', functionId)
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .executeTakeFirstOrThrow(),
    )
    return {
      function: functionDetailDto(row),
      versionCount: Number(counted.count),
      copiedFrom:
        row.copiedFromVersionId === null
          ? null
          : yield* copiedFrom(as.tenantId, row.copiedFromVersionId),
    }
  })

  const updateDraft = Effect.fn('FormulaLibrary.updateDraft')(function* (
    functionId: string,
    patch: DraftPatch,
    as: Principal,
  ) {
    const { tenantId, userId } = as
    const row = yield* authoringRow(functionId, as)
    if (row.archivedAt !== null) return yield* new FormulaFunctionArchived()
    // a patch that names nothing changes nothing: no revision, no audit
    // event to explain later
    if (patch.name === undefined && patch.description === undefined && patch.draft === undefined) {
      return functionDetailDto(row)
    }
    // read against the language the draft had before it is held; were it
    // another by then, so were the revision, which is asked for below
    const draft =
      patch.draft && (yield* readContent({ language: row.draftLanguage, ...patch.draft }))
    if (draft !== undefined) yield* chargeDraftWrite(as)
    // What a save answers with is read in its own transaction, under the
    // lock it took: read afterwards, it could be another window's save
    // that landed in between, and a publish made on the strength of that
    // answer would freeze a content this author never saw.
    const saved = yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* heldRow(functionId, as)
          if (locked.archivedAt !== null) return yield* new FormulaFunctionArchived()
          if (locked.draftRevision !== patch.expectedDraftRevision) {
            return yield* new FormulaDraftConflict({ draftRevision: locked.draftRevision })
          }
          // A revision is a change to what could be published and to nothing
          // else. A save that repeats the content, or only renames the
          // formula, moves no revision and leaves no snapshot of a state that
          // already has one.
          const content =
            draft !== undefined && contentSha256(draft) !== contentSha256(draftOf(locked))
              ? draft
              : undefined
          const name = patch.name === locked.name ? undefined : patch.name
          const description =
            patch.description === locked.description ? undefined : patch.description
          const details = name !== undefined || description !== undefined
          if (content === undefined && !details) return yield* foundRow(tenantId, functionId)
          // The words have their own token. A rename moves no draft revision,
          // so two windows that each read revision 8 - one renaming, one
          // rewriting the description - would both be accepted against it and
          // the later save would drop the earlier one's words without either
          // author seeing anything.
          if (details && patch.expectedDetailsRevision !== locked.detailsRevision) {
            return yield* new FormulaDetailsConflict({ detailsRevision: locked.detailsRevision })
          }
          const revisionNo = locked.draftRevision + (content === undefined ? 0 : 1)
          yield* query((k) =>
            k
              .updateTable('FormulaFunction')
              .set({
                ...(name === undefined ? {} : { name }),
                ...(description === undefined ? {} : { description }),
                ...(content === undefined ? {} : draftColumns(content)),
                draftRevision: revisionNo,
                detailsRevision: locked.detailsRevision + (details ? 1 : 0),
                updatedBy: userId,
                updatedAt: sql`now()`,
              })
              .where('tenantId', '=', tenantId)
              .where('id', '=', functionId)
              .execute(),
          )
          // the draft's own history is the revision row; nothing about a save
          // goes to the audit trail twice
          if (content !== undefined) {
            yield* appendRevision({
              tenantId,
              functionId,
              revisionNo,
              content,
              savedBy: userId,
              origin: 'saved',
            })
          }
          // what a formula is called leaves no trace of its own, so a rename
          // is recorded; with the mutation, or not at all
          if (details) {
            yield* audit.record(FormulaFunctionDetailsChanged, {
              tenantId,
              actor: actorOf(as),
              target: { id: functionId, label: name ?? locked.name },
              details: {
                changes: [
                  ...(name === undefined ? [] : [{ field: 'name', from: locked.name, to: name }]),
                  // what it said before may be long, and is said to have changed
                  ...(description === undefined
                    ? []
                    : [{ field: 'description', from: null, to: null }]),
                ],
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
    functionId: string,
    status: 'active' | 'archived',
    as: Principal,
  ) {
    const { tenantId, userId } = as
    const archive = status === 'archived'
    // read back under the lock, like a save: what it answers is what it did
    const row = yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* heldRow(functionId, as)
          if ((locked.archivedAt !== null) !== archive) {
            yield* query((k) =>
              k
                .updateTable('FormulaFunction')
                .set({
                  archivedAt: archive ? sql`now()` : null,
                  updatedBy: userId,
                  updatedAt: sql`now()`,
                })
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .execute(),
            )
            yield* audit.record(archive ? FormulaFunctionArchivedAction : FormulaFunctionRestored, {
              tenantId,
              actor: actorOf(as),
              target: { id: functionId, label: locked.name },
              details: {},
            })
          }
          return yield* foundRow(tenantId, functionId)
        }),
      ),
    )
    return functionDetailDto(row)
  })

  /**
   * Deletes a formula nobody has published: the row goes, and its whole
   * draft history with it.
   *
   * The revision the caller was looking at has to be the current one still:
   * a tab left open on revision 7 must not take away the work a second tab
   * saved as revision 8. And the function is held while a publication is
   * looked for, so publishing and deleting serialize against each other, and
   * whichever comes second finds a world the first one already decided.
   */
  const deleteFunction = Effect.fn('FormulaLibrary.deleteFunction')(function* (
    functionId: string,
    expectedDraftRevision: number,
    as: Principal,
  ) {
    const { tenantId } = as
    yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* heldRow(functionId, as)
          if (locked.draftRevision !== expectedDraftRevision) {
            return yield* new FormulaDraftConflict({ draftRevision: locked.draftRevision })
          }
          const published = yield* query((k) =>
            k
              .selectFrom('FormulaVersion')
              .select('id')
              .where('tenantId', '=', tenantId)
              .where('functionId', '=', functionId)
              .limit(1)
              .executeTakeFirst(),
          )
          if (published !== undefined) return yield* new FormulaFunctionPublished()
          yield* query((k) =>
            k
              .deleteFrom('FormulaFunction')
              .where('tenantId', '=', tenantId)
              .where('id', '=', functionId)
              .execute(),
          )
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
