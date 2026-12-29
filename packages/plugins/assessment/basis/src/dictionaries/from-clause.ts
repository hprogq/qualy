import { Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { wholeTable } from '../charters/clause-parts.ts'
import type { LibraryContext } from '../charters/context.ts'
import { clausesBeside } from '../charters/db.ts'
import { type CharterNotFound, DictionaryRefused } from '../errors.ts'
import { COLUMNS_MOST, ROWS_MOST } from './columns.ts'
import { writeRows } from './db.ts'
import { recount } from './draft.ts'
import { begin, columnKey } from './editing.ts'
import { listOf, readTable } from './lists.ts'
import { filled } from './tables.ts'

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
            const { columns, rows } = listOf(
              [readTable({ name, rows: filled(table.rows) }, true)],
              name,
              columnKey,
            )
            if (columns.length > COLUMNS_MOST || rows.length > ROWS_MOST) {
              return yield* new DictionaryRefused({ reason: 'too-many' })
            }
            const who = yield* by(as)
            const draft = yield* begin(tenantId, { orgNodeId, name: name.trim(), columns }, who)
            yield* writeRows(
              tenantId,
              draft,
              rows.map((cells, n) => ({ key: null, position: n + 1, cells })),
              who,
            )
            yield* recount(tenantId, { id: draft.dictionaryId, currentEditionId: null }, draft, who)
            return { dictionaryId: draft.dictionaryId }
          }),
        ),
      ),
  ),
})
