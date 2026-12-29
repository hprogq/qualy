import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { BadRequest } from '@qualy/api-kit/schema'
import type { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import {
  type AssessmentConfigurationAccess,
  basisChanged,
  BasisChanges,
} from '@qualy/plugin-assessment/plugin'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { keptBy, shelf } from '../charters/access.ts'
import type { LibraryContext } from '../charters/context.ts'
import { db } from '../charters/db.ts'
import type { RoundReach } from '../charters/round-reach.ts'
import { DictionaryChanged } from '../errors.ts'
import { DICTIONARY_ID, reach, UNIT } from './access.ts'
import type { Column } from './columns.ts'
import { countDifferences } from './db.ts'
import { changedColumns } from './draft.ts'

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
  readonly name: string
  readonly unit: string
  readonly rows: number
  readonly withdrawn: boolean
  /** what the edition in force has otherwise, where nobody has decided about it yet */
  readonly later: {
    readonly number: number
    readonly label: string | null
    readonly added: number
    readonly removed: number
    readonly changed: number
    /** how many of its columns are new, otherwise or gone */
    readonly columns: number
  } | null
}

export interface BoundDictionaries {
  readonly dictionaries: readonly BoundDictionary[]
  /** which list this is; null for one with nothing on it */
  readonly token: string | null
}

/** a dictionary a round may refer to */
export interface DictionaryChoice {
  readonly id: string
  readonly name: string
  readonly unit: string
  readonly rows: number
}

/** as many as one question is looked up in */
export const DICTIONARIES_MOST = 10

type Refusal = BatchNotFound | AccessDenied

export interface BindingMethods {
  readonly bound: (
    as: Principal,
    batchId: string,
  ) => Effect.Effect<readonly ({ readonly itemId: string } & BoundDictionaries)[], Refusal>
  readonly bind: (
    as: Principal,
    batchId: string,
    itemId: string,
    input: { readonly token: string | null; readonly dictionaryIds: readonly string[] },
  ) => Effect.Effect<BoundDictionaries, Refusal | ItemNotFound | DictionaryChanged | BadRequest>
  /** of each with a later edition: follow it, or keep to the one there is */
  readonly follow: (
    as: Principal,
    batchId: string,
    itemId: string,
    input: { readonly follow: readonly string[]; readonly keep: readonly string[] },
  ) => Effect.Effect<BoundDictionaries, Refusal | ItemNotFound>
  readonly choices: (
    as: Principal,
    batchId: string,
  ) => Effect.Effect<readonly DictionaryChoice[], Refusal>
}

export interface BoundRow {
  readonly itemId: string
  readonly id: string
  readonly editionId: string
  readonly number: number
  readonly label: string | null
  readonly name: string
  readonly unit: string
  readonly rows: number
  readonly columns: readonly Column[]
  readonly withdrawn: boolean
  readonly keptOver: string | null
  readonly currentId: string | null
  readonly currentNumber: number | null
  readonly currentLabel: string | null
  readonly currentColumns: readonly Column[] | null
}

/** the dictionaries questions of a round are looked up in, in the order of each */
export const boundRows = (tenantId: string, batchId: string, itemId?: string) =>
  shelf.query((k) =>
    sql<BoundRow>`
      select b.item_id as "itemId", d.id, b.edition_id as "editionId", e.number, e.label, d.name,
        n.name as unit, e.rows, e.columns, d.withdrawn_at is not null as withdrawn,
        b.kept_over as "keptOver", d.current_edition_id as "currentId",
        f.number as "currentNumber", f.label as "currentLabel", f.columns as "currentColumns"
      from item_dictionaries b
      join dictionaries d on d.tenant_id = b.tenant_id and d.id = b.dictionary_id
      join org_nodes n on n.tenant_id = d.tenant_id and n.id = d.org_node_id
      join dictionary_editions e on e.tenant_id = b.tenant_id and e.id = b.edition_id
      left join dictionary_editions f on f.tenant_id = d.tenant_id and f.id = d.current_edition_id
      where b.tenant_id = ${tenantId} and b.batch_id = ${batchId}
        ${itemId === undefined ? sql`` : sql`and b.item_id = ${itemId}`}
      order by b.item_id, b.position, b.id
    `
      .execute(k as never)
      .then(({ rows }) => rows),
  )

const tokenOf = (rows: readonly BoundRow[]): string | null =>
  rows.length === 0
    ? null
    : createHash('sha256')
        .update(JSON.stringify(rows.map(({ id, editionId }) => [id, editionId])))
        .digest('hex')

const listOf = Effect.fnUntraced(function* (tenantId: string, rows: readonly BoundRow[]) {
  const dictionaries = yield* Effect.forEach(rows, (row) =>
    Effect.gen(function* () {
      const { id, editionId, number, currentId, currentNumber, keptOver } = row
      const other =
        currentNumber !== null && currentId !== editionId && keptOver !== currentId
          ? {
              number: currentNumber,
              label: row.currentLabel,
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
        name: row.name,
        unit: row.unit,
        rows: row.rows,
        withdrawn: row.withdrawn,
        later: says === 0 ? null : other,
      } satisfies BoundDictionary
    }),
  )
  return { dictionaries, token: tokenOf(rows) } satisfies BoundDictionaries
})

export const makeBinding = (
  { withDb, by, access }: LibraryContext,
  rounds: AssessmentConfigurationAccess['Service'],
  { requireItem }: Pick<RoundReach, 'requireItem'>,
  changes: BasisChanges['Service'],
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

  const changed = (tenantId: string, batchId: string, itemId: string) =>
    basisChanged({ tenantId, batchId, itemId }).pipe(Effect.provideService(BasisChanges, changes))

  const writeAll = Effect.fnUntraced(function* (
    as: Principal,
    batchId: string,
    itemId: string,
    all: readonly {
      readonly id: string
      readonly editionId: string
      readonly keptOver: string | null
    }[],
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
          all.map(({ id, editionId, keptOver }, position) => ({
            tenantId: as.tenantId,
            batchId,
            itemId,
            dictionaryId: id,
            editionId,
            keptOver,
            position,
            boundAt: at,
            boundBy: userId,
          })),
        )
        .execute(),
    )
  })

  const listFor = (tenantId: string, batchId: string, itemId: string) =>
    Effect.flatMap(boundRows(tenantId, batchId, itemId), (rows) => listOf(tenantId, rows))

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
              (list) => ({ itemId, ...list }),
            ),
          )
        }),
      ),
    ),

    bind: Effect.fn('Dictionaries.bind')((as, batchId, itemId, { token, dictionaryIds }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            yield* rounds.holdManaged(tenantId, batchId, as)
            yield* requireItem(as, batchId, itemId)
            const before = yield* boundRows(tenantId, batchId, itemId)
            if (tokenOf(before) !== token) return yield* new DictionaryChanged()
            const wanted = [...new Set(dictionaryIds)]
            const had = new Map(before.map((row) => [row.id, row]))
            const usable = new Map(
              (yield* usableFor(as, batchId)).map(({ id, editionId }) => [id, editionId]),
            )
            const next = wanted.flatMap((id) => {
              const was = had.get(id)
              if (was) return [{ id, editionId: was.editionId, keptOver: was.keptOver }]
              const editionId = usable.get(id)
              return editionId === undefined ? [] : [{ id, editionId, keptOver: null }]
            })
            // one that may not be referred to and one that is not there are the same
            if (next.length !== wanted.length) {
              return yield* new BadRequest({
                message: 'a dictionary is not one this round may use',
              })
            }
            yield* writeAll(as, batchId, itemId, next)
            yield* changed(tenantId, batchId, itemId)
            return yield* listFor(tenantId, batchId, itemId)
          }),
        ),
      ),
    ),

    follow: Effect.fn('Dictionaries.follow')((as, batchId, itemId, { follow, keep }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            yield* rounds.holdManaged(tenantId, batchId, as)
            yield* requireItem(as, batchId, itemId)
            const rows = yield* boundRows(tenantId, batchId, itemId)
            yield* writeAll(
              as,
              batchId,
              itemId,
              rows.map(({ id, editionId, keptOver, currentId }) =>
                follow.includes(id) && currentId !== null
                  ? { id, editionId: currentId, keptOver: null }
                  : { id, editionId, keptOver: keep.includes(id) ? currentId : keptOver },
              ),
            )
            yield* changed(tenantId, batchId, itemId)
            return yield* listFor(tenantId, batchId, itemId)
          }),
        ),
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
  }
}
