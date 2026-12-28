import { Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { wholeTable } from '../charters/clause-parts.ts'
import type { LibraryContext } from '../charters/context.ts'
import { clausesBeside } from '../charters/db.ts'
import { type CharterNotFound, DictionaryRefused } from '../errors.ts'
import { type Cells, type Column, COLUMNS_MOST, ROWS_MOST } from './columns.ts'
import { writeRows } from './db.ts'
import { recount } from './draft.ts'
import { begin, columnKey } from './editing.ts'
import { followable, matchColumns } from './matching.ts'
import { columnsAfter } from './planning.ts'
import { filled, headOf } from './tables.ts'

// A table that stands in a charter as a dictionary of its own: what somebody
// put into an annex is often the very list that claims are looked up in.

export interface FromClauseMethods {
  /** a new one of the charter's unit, with every row of the table and published by nobody */
  readonly createFromClause: (
    as: Principal,
    input: { readonly charterId: string; readonly clauseId: string; readonly name: string },
  ) => Effect.Effect<
    { readonly dictionaryId: string },
    AccessDenied | CharterNotFound | DictionaryRefused | BadRequest
  >
}

/** a table as a list: its columns as they would be proposed for a file, and all that stands in them */
const listOf = (table: readonly (readonly string[])[]) => {
  const lines = filled(table)
  // its first line is the head, unless that says something of the whole table
  const head = headOf(lines) ?? 0
  const heads = lines[head] ?? []
  const rows = lines.slice(head + 1)
  const names: Column = { key: columnKey(), name: '', kind: 'text', role: 'name' }
  const mappings = followable(matchColumns([names], [], heads, rows), [names], true)
  const { columns, keys } = columnsAfter([names], mappings, columnKey)
  const cellsOf = (row: readonly string[]): Cells =>
    Object.fromEntries(
      [...keys].flatMap(([at, key]) => (row[at] === '' ? [] : [[key, row[at]!] as const])),
    )
  return { columns, rows: rows.map(cellsOf) }
}

export const makeFromClause = ({ withDb, by, access }: LibraryContext): FromClauseMethods => ({
  createFromClause: Effect.fn('Dictionaries.createFromClause')(
    (as, { charterId, clauseId, name }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const { orgNodeId } = yield* access.hold(as, charterId)
            const table = wholeTable(yield* clausesBeside(tenantId, charterId, clauseId), clauseId)
            if (table === null) return yield* new BadRequest({ message: 'the clause has no table' })
            const { columns, rows } = listOf(table.rows)
            if (columns.length > COLUMNS_MOST || rows.length > ROWS_MOST) {
              return yield* new DictionaryRefused({ reason: 'too-many' })
            }
            const who = yield* by(as)
            const draft = yield* begin(tenantId, { orgNodeId, name: name.trim(), columns }, who)
            yield* writeRows(
              tenantId,
              draft,
              rows.map((cells, n) => ({ key: null, position: n + 1, revision: 1, cells })),
              who,
            )
            yield* recount(tenantId, { id: draft.dictionaryId, currentEditionId: null }, draft, who)
            return { dictionaryId: draft.dictionaryId }
          }),
        ),
      ),
  ),
})
