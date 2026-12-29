import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import type { AssessmentConfigurationAccess } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'

// The questions that go by something of the library, as whoever keeps it is
// told of them. A charter comes to units whose rounds its keeper has nothing
// to do with: those are counted, and not named.

export interface Use {
  readonly batchId: string
  readonly batchName: string
  readonly itemId: string
  readonly itemTitle: string
  /** the edition it goes by, what that is called, and whether it is the one in force */
  readonly number: number
  readonly label: string | null
  readonly current: boolean
  /** the moment it began to, as `2026-03-02T01:02:03.004Z` */
  readonly boundAt: string
}

/** a moment as it goes over the wire, out of a query that is written by hand */
export const momentOf = (moment: RawBuilder<unknown>) =>
  sql<string>`to_char(${moment} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

export interface UsesSeen<One extends Use> {
  readonly uses: readonly One[]
  /** how many questions of rounds the reader may not see go by it as well */
  readonly hidden: number
}

export const usesSeen = <One extends Use>(
  rounds: AssessmentConfigurationAccess['Service'],
  as: Principal,
  uses: readonly One[],
): Effect.Effect<UsesSeen<One>> =>
  Effect.map(
    rounds.roundsSeen(as.tenantId, [...new Set(uses.map(({ batchId }) => batchId))], as),
    (ids) => {
      const seen = new Set(ids)
      return {
        uses: uses.filter(({ batchId }) => seen.has(batchId)),
        hidden: new Set(uses.flatMap(({ batchId, itemId }) => (seen.has(batchId) ? [] : [itemId])))
          .size,
      }
    },
  )
