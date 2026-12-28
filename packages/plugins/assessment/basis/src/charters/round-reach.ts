import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { ItemNotFound } from '@qualy/plugin-assessment/errors'
import type {
  AssessmentConfigurationAccess,
  AssessmentItemCandidates,
} from '@qualy/plugin-assessment/plugin'
import { type AuthorizationScope, type Principal, scopeCoverage } from '@qualy/rbac-contract'
import type { LibraryContext } from './context.ts'

// What of the library a round may go by, and which questions it has.

export const makeRoundReach = (
  { access }: LibraryContext,
  rounds: AssessmentConfigurationAccess['Service'],
  items: AssessmentItemCandidates['Service'],
) => {
  /**
   * The editions a round may refer to: in force, of a unit the round is run
   * under, offered to one, or kept by whoever is asking.
   */
  const usable = (
    tenantId: string,
    anchors: readonly string[],
    scope: AuthorizationScope,
  ): RawBuilder<unknown> => sql`
    select c.current_edition_id from charters c
    join org_nodes n on n.tenant_id = c.tenant_id and n.id = c.org_node_id
    where c.tenant_id = ${tenantId} and c.current_edition_id is not null
      and c.withdrawn_at is null
      and (${scopeCoverage(scope, {
        id: sql.ref('n.id'),
        tenantId: sql.ref('n.tenant_id'),
        path: sql.ref('n.path'),
      })}
      or exists (
        select 1 from org_nodes a
        where a.tenant_id = c.tenant_id and a.id = any(${[...anchors]}::uuid[])
          and (a.path <@ n.path or exists (
            select 1 from charter_shares s
            join org_nodes t on t.tenant_id = s.tenant_id and t.id = s.org_node_id
            where s.tenant_id = c.tenant_id and s.charter_id = c.id and a.path <@ t.path))
      ))`

  const usableFor = Effect.fnUntraced(function* (as: Principal, batchId: string) {
    const { managementAnchors } = yield* rounds.boundary(as.tenantId, batchId)
    return usable(as.tenantId, managementAnchors, yield* access.reachOf(as))
  })

  const requireItem = Effect.fnUntraced(function* (as: Principal, batchId: string, itemId: string) {
    const frame = yield* items.frame(as.tenantId, batchId, as)
    if (!frame.items.some(({ id }) => id === itemId)) return yield* new ItemNotFound()
  })

  return { usableFor, requireItem }
}

export type RoundReach = ReturnType<typeof makeRoundReach>
