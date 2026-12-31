import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import {
  type AssessmentConfigurationAccess,
  type QuestionAt,
  QuestionPartRefused,
} from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { keptBy, shelf } from '../charters/access.ts'
import type { LibraryContext } from '../charters/context.ts'
import { db } from '../charters/db.ts'
import { DictionaryNotFound } from '../errors.ts'
import { PART } from '../question/words.ts'
import { DICTIONARY_ID, reach, UNIT } from './access.ts'
import type { Column } from './columns.ts'
import { countDifferences } from './db.ts'
import { changedColumns } from './draft.ts'
import type { Asked } from './library.ts'
import { type Compared, comparedPage, type ReadPage, readPage, type RowChange } from './pages.ts'

// The dictionaries the claims of a question are looked up in.
//
// A round refers to an edition and keeps to it, as it does to the words of a
// clause: what a claim is held against does not change under whoever judges
// it because somebody put a list right. Whoever runs the round is told that
// there is a later one, and says whether to follow.

export interface BoundDictionary {
  readonly id: string
  readonly editionId: string
  /** the edition the question goes by, and what that is called */
  readonly number: number
  readonly label: string | null
  readonly publishedAt: Date | null
  readonly name: string
  readonly unit: string
  readonly rows: number
  readonly withdrawn: boolean
  /** what the edition in force has otherwise, where the question goes by an older one */
  readonly later: {
    readonly editionId: string
    readonly number: number
    readonly label: string | null
    readonly publishedAt: Date | null
    readonly added: number
    readonly removed: number
    readonly changed: number
    /** how many of its columns are new, otherwise or gone */
    readonly columns: number
  } | null
}

/** a dictionary a round may refer to */
export interface DictionaryChoice {
  readonly id: string
  readonly name: string
  readonly unit: string
  readonly rows: number
}

type Refusal = BatchNotFound | AccessDenied

export interface BindingMethods {
  readonly bound: (
    as: Principal,
    batchId: string,
  ) => Effect.Effect<
    readonly { readonly itemId: string; readonly dictionaries: readonly BoundDictionary[] }[],
    Refusal
  >
  /**
   * Has a question be looked up in these from now on, each in an edition that
   * is named, in the transaction that saves the question. Answers whether that
   * is anything else than before.
   */
  readonly goBy: (
    as: Principal,
    at: QuestionAt,
    wanted: readonly { readonly id: string; readonly editionId: string }[],
  ) => Effect.Effect<boolean, QuestionPartRefused>
  readonly choices: (
    as: Principal,
    batchId: string,
  ) => Effect.Effect<readonly DictionaryChoice[], Refusal>
  /**
   * These as a question that is looked up in them has them, each in the
   * edition that is named or the one in force; one the round may not use is
   * not among them.
   */
  readonly named: (
    as: Principal,
    batchId: string,
    wanted: readonly { readonly id: string; readonly editionId?: string | undefined }[],
  ) => Effect.Effect<readonly BoundDictionary[], Refusal>
  /** a page of what the edition in force of one of them has otherwise than another one */
  readonly changesFor: (
    as: Principal,
    batchId: string,
    dictionaryId: string,
    asked: Asked & {
      readonly from: string
      /** what became of a row; all of them where it is missing */
      readonly how?: RowChange | undefined
    },
  ) => Effect.Effect<Compared, Refusal | DictionaryNotFound>
  /**
   * A page of one of them, for whoever runs the round and is about to have a
   * question looked up in it: as it stands in the edition in force, or in
   * another one a question of the round goes by or once went by.
   */
  readonly rowsFor: (
    as: Principal,
    batchId: string,
    dictionaryId: string,
    asked: Asked & {
      readonly editionId?: string | undefined
      readonly search?: string | undefined
    },
  ) => Effect.Effect<ReadPage, Refusal | DictionaryNotFound>
}

export interface BoundRow {
  readonly itemId: string
  readonly id: string
  readonly editionId: string
  readonly number: number
  readonly label: string | null
  /** as the database writes a time down */
  readonly publishedAt: string | null
  readonly name: string
  readonly unit: string
  readonly rows: number
  readonly columns: readonly Column[]
  readonly withdrawn: boolean
  readonly currentId: string | null
  readonly currentNumber: number | null
  readonly currentLabel: string | null
  readonly currentPublishedAt: string | null
  readonly currentColumns: readonly Column[] | null
}

/** an edition of a dictionary, with what is in force instead */
const asBound = (from: RawBuilder<unknown>) => sql`
  d.id, e.id as "editionId", e.number, e.label, e.published_at as "publishedAt", d.name,
    n.name as unit, e.rows, e.columns, d.withdrawn_at is not null as withdrawn,
    d.current_edition_id as "currentId",
    f.number as "currentNumber", f.label as "currentLabel",
    f.published_at as "currentPublishedAt", f.columns as "currentColumns"
  from ${from}
  join dictionaries d on d.tenant_id = e.tenant_id and d.id = e.dictionary_id
  join org_nodes n on n.tenant_id = d.tenant_id and n.id = d.org_node_id
  left join dictionary_editions f on f.tenant_id = d.tenant_id and f.id = d.current_edition_id`

/** the dictionaries questions of a round are looked up in, in the order of each */
export const boundRows = (tenantId: string, batchId: string, itemId?: string) =>
  shelf.query((k) =>
    sql<BoundRow>`
      select b.item_id as "itemId", ${asBound(sql`item_dictionaries b
        join dictionary_editions e on e.tenant_id = b.tenant_id and e.id = b.edition_id`)}
      where b.tenant_id = ${tenantId} and b.batch_id = ${batchId}
        ${itemId === undefined ? sql`` : sql`and b.item_id = ${itemId}`}
      order by b.item_id, b.position, b.id
    `
      .execute(k as never)
      .then(({ rows }) => rows),
  )

/** these as they would be bound, before any question is looked up in them */
const wouldBind = (tenantId: string, editionIds: readonly string[]) =>
  shelf.query((k) =>
    sql<BoundRow>`
      select '' as "itemId", ${asBound(sql`dictionary_editions e`)}
      where e.tenant_id = ${tenantId} and e.id = any(${[...editionIds]}::uuid[])
      order by array_position(${[...editionIds]}::uuid[], e.id)
    `
      .execute(k as never)
      .then(({ rows }) => rows),
  )

const timeOf = (at: string | null): Date | null => (at === null ? null : new Date(at))

/** each with what its edition in force says otherwise, counted */
const listOf = (tenantId: string, rows: readonly BoundRow[]) =>
  Effect.forEach(rows, (row) =>
    Effect.gen(function* () {
      const { id, editionId, number, currentId, currentNumber } = row
      const other =
        currentId !== null && currentNumber !== null && currentId !== editionId
          ? {
              editionId: currentId,
              number: currentNumber,
              label: row.currentLabel,
              publishedAt: timeOf(row.currentPublishedAt),
              ...(yield* countDifferences(tenantId, id, number, currentNumber)),
              columns: changedColumns(row.columns, row.currentColumns ?? []),
            }
          : null
      // an edition that says the same is nothing to decide about
      const says = other === null ? 0 : other.added + other.removed + other.changed + other.columns
      return {
        id,
        editionId,
        number,
        label: row.label,
        publishedAt: timeOf(row.publishedAt),
        name: row.name,
        unit: row.unit,
        rows: row.rows,
        withdrawn: row.withdrawn,
        later: says === 0 ? null : other,
      } satisfies BoundDictionary
    }),
  )

export const makeBinding = (
  { withDb, by, access }: LibraryContext,
  rounds: AssessmentConfigurationAccess['Service'],
): BindingMethods => {
  /** those in force that come to a round, or are kept by whoever is asking, with their edition */
  const usableFor = Effect.fnUntraced(function* (as: Principal, batchId: string) {
    const { managementAnchors } = yield* rounds.boundary(as.tenantId, batchId)
    const scope = yield* access.reachOf(as)
    return yield* shelf.query((k) =>
      k
        .selectFrom('Dictionary as d')
        .innerJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 'd.tenantId').onRef('n.id', '=', 'd.orgNodeId'),
        )
        .innerJoin('DictionaryEdition as e', (join) =>
          join.onRef('e.tenantId', '=', 'd.tenantId').onRef('e.id', '=', 'd.currentEditionId'),
        )
        .select(['d.id', 'd.name', 'n.name as unit', 'e.rows', 'e.id as editionId'])
        .where('d.tenantId', '=', as.tenantId)
        .where('d.withdrawnAt', 'is', null)
        .where((eb) =>
          eb.or([keptBy(scope, UNIT), reach.comesTo(managementAnchors, DICTIONARY_ID, UNIT)]),
        )
        .orderBy('n.path')
        .orderBy('d.name')
        .limit(1_000)
        .execute(),
    )
  })

  const writeAll = Effect.fnUntraced(function* (
    as: Principal,
    { batchId, itemId }: QuestionAt,
    all: readonly { readonly id: string; readonly editionId: string }[],
  ) {
    const { at, userId } = yield* by(as)
    yield* db.query((k) =>
      k
        .deleteFrom('ItemDictionary')
        .where('tenantId', '=', as.tenantId)
        .where('batchId', '=', batchId)
        .where('itemId', '=', itemId)
        .execute(),
    )
    if (all.length === 0) return
    yield* db.query((k) =>
      k
        .insertInto('ItemDictionary')
        .values(
          all.map(({ id, editionId }, position) => ({
            tenantId: as.tenantId,
            batchId,
            itemId,
            dictionaryId: id,
            editionId,
            position,
            boundAt: at,
            boundBy: userId,
          })),
        )
        .execute(),
    )
  })

  /**
   * The editions earlier versions of a question were looked up in, or of any
   * question of the round: a version can always be put back.
   */
  const onceHeld = (tenantId: string, of: { itemId: string } | { batchId: string }) =>
    Effect.map(
      shelf.query((k) =>
        sql<{ id: string; editionId: string }>`
          select distinct one->>'id' as id, one->>'editionId' as "editionId"
          from assessment_item_revisions r
          cross join lateral jsonb_array_elements(
            coalesce(r.parts->${PART}::text->'dictionaries', '[]')) one
          where r.tenant_id = ${tenantId} and ${
            'itemId' in of
              ? sql`r.item_id = ${of.itemId}`
              : sql`r.item_id in (
                  select i.id from assessment_items i
                  where i.tenant_id = r.tenant_id and i.batch_id = ${of.batchId})`
          }
        `
          .execute(k as never)
          .then(({ rows }) => rows),
      ),
      (rows) => new Set(rows.map(({ id, editionId }) => `${id} ${editionId}`)),
    )

  const goBy = Effect.fnUntraced(function* (
    as: Principal,
    at: QuestionAt,
    wanted: readonly { readonly id: string; readonly editionId: string }[],
  ) {
    const before = yield* boundRows(at.tenantId, at.batchId, at.itemId)
    const next = [...new Map(wanted.map((one) => [one.id, one])).values()]
    const usable = new Set([
      ...before.map(({ id, editionId }) => `${id} ${editionId}`),
      ...(yield* usableFor(as, at.batchId)).map(({ id, editionId }) => `${id} ${editionId}`),
      ...(yield* onceHeld(at.tenantId, { itemId: at.itemId })),
    ])
    // one that may not be referred to and one that is not there are the same
    const issues = next.flatMap(({ id, editionId }, i) =>
      usable.has(`${id} ${editionId}`)
        ? []
        : [{ path: `dictionaries.${i}`, reason: 'dictionary-not-usable' }],
    )
    if (issues.length > 0) return yield* new QuestionPartRefused({ issues })
    if (
      next.length === before.length &&
      next.every(
        ({ id, editionId }, i) => before[i]!.id === id && before[i]!.editionId === editionId,
      )
    ) {
      return false
    }
    yield* writeAll(as, at, next)
    return true
  })

  /** the edition in force of what the round may use, and every one it uses or once used */
  const knownIn = Effect.fnUntraced(function* (as: Principal, batchId: string) {
    yield* rounds.requireManage(as.tenantId, batchId, as)
    const inForce = new Map(
      (yield* usableFor(as, batchId)).map(({ id, editionId }) => [id, editionId]),
    )
    const held = new Set([
      ...[...inForce].map(([id, editionId]) => `${id} ${editionId}`),
      ...(yield* boundRows(as.tenantId, batchId)).map(({ id, editionId }) => `${id} ${editionId}`),
      ...(yield* onceHeld(as.tenantId, { batchId })),
    ])
    return {
      /** the one that is named, or the one in force; nothing where the round may not use it */
      edition: (id: string, editionId: string | undefined): string | undefined => {
        const wanted = editionId ?? inForce.get(id)
        return wanted !== undefined && held.has(`${id} ${wanted}`) ? wanted : undefined
      },
    }
  })

  return {
    bound: Effect.fn('Dictionaries.bound')((as, batchId) =>
      withDb(
        Effect.gen(function* () {
          yield* rounds.requireManage(as.tenantId, batchId, as)
          const rows = yield* boundRows(as.tenantId, batchId)
          return yield* Effect.forEach([...new Set(rows.map(({ itemId }) => itemId))], (itemId) =>
            Effect.map(
              listOf(
                as.tenantId,
                rows.filter((row) => row.itemId === itemId),
              ),
              (dictionaries) => ({ itemId, dictionaries }),
            ),
          )
        }),
      ),
    ),

    // whoever saves the question holds its round: that there is one is known
    goBy: Effect.fn('Dictionaries.goBy')((as, at, wanted) =>
      withDb(goBy(as, at, wanted)).pipe(
        Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)),
      ),
    ),

    choices: Effect.fn('Dictionaries.choices')((as, batchId) =>
      withDb(
        Effect.gen(function* () {
          yield* rounds.requireManage(as.tenantId, batchId, as)
          return (yield* usableFor(as, batchId)).map(({ editionId: _, ...one }) => one)
        }),
      ),
    ),

    named: Effect.fn('Dictionaries.named')((as, batchId, wanted) =>
      withDb(
        Effect.gen(function* () {
          const known = yield* knownIn(as, batchId)
          const editions = wanted.flatMap(({ id, editionId }) => known.edition(id, editionId) ?? [])
          return yield* listOf(as.tenantId, yield* wouldBind(as.tenantId, editions))
        }),
      ),
    ),

    changesFor: Effect.fn('Dictionaries.changesFor')((as, batchId, id, { from, ...asked }) =>
      withDb(
        Effect.gen(function* () {
          const known = yield* knownIn(as, batchId)
          const was = known.edition(id, from)
          const [row] = was === undefined ? [] : yield* wouldBind(as.tenantId, [was])
          if (row === undefined || row.id !== id || row.currentNumber === null) {
            return yield* new DictionaryNotFound()
          }
          return yield* comparedPage(
            as.tenantId,
            id,
            row,
            { number: row.currentNumber, columns: row.currentColumns ?? [] },
            asked,
          )
        }),
      ),
    ),

    rowsFor: Effect.fn('Dictionaries.rowsFor')(
      (as, batchId, dictionaryId, { editionId, ...asked }) =>
        withDb(
          Effect.gen(function* () {
            const known = yield* knownIn(as, batchId)
            const wanted = known.edition(dictionaryId, editionId)
            const page = wanted === undefined ? null : yield* readPage(as.tenantId, wanted, asked)
            return page ?? (yield* new DictionaryNotFound())
          }),
        ),
    ),
  }
}
