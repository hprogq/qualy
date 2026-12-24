import { Context, Effect, Layer } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { Placement } from '@qualy/auth-contract'
import { OrgProvisioning } from '@qualy/org-contract/effect'
import type { Orm } from '@qualy/plugin-database/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { orgBasics } from './basics.ts'
import { orgDeps } from './deps.ts'
import { type Forest, makeForest } from './forest.ts'
import { makeNodeChanges, type NodeChanges } from './nodes.ts'
import { makeOrgProvisioning } from './provisioning.ts'
import { makeRecycling, type Recycling } from './recycling.ts'
import { makeRules, type Rules } from './rules.ts'
import { makeTypes, type Types } from './types.ts'

// org as an Effect layer.
//
// Every structural write takes the tenant's lock first, decides authority
// again on the locked connection, and then asks each peer about the state it
// is about to commit. The router's check ran before the lock, and a move made
// meanwhile can re-anchor the target, so the one inside is a second decision
// rather than a repeat of the first. A peer asked from in here joins the same
// transaction, because the connection travels in the fiber.

export class Org extends Context.Service<
  Org,
  NodeChanges &
    Recycling &
    Forest &
    Types &
    Rules & {
      /** the bulk door; also provided on its own tag for the plugins that only need it */
      readonly provisioning: OrgProvisioning['Service']
    }
>()('@qualy/plugin-org/Org') {}

export const make = Effect.fn('Org.make')(function* () {
  const deps = yield* orgDeps
  const basics = orgBasics(deps)
  const nodes = makeNodeChanges(deps, basics)
  return Org.of({
    ...nodes,
    ...makeRecycling(deps, basics),
    ...makeForest(basics),
    ...makeTypes(deps, basics),
    ...makeRules(deps, basics),
    ...makeOrgProvisioning(deps, basics, nodes.createNode),
  })
})

/**
 * What this plugin contributes.
 *
 * It requires both peers and provides nothing to them, which is the direction
 * that keeps the graph acyclic.
 */
/** the service alone; the entry composes it with what the plugin registers */
export const serviceLayer: Layer.Layer<
  Org | OrgProvisioning,
  never,
  Orm | Rbac | Placement | Audit
> = Layer.effectContext(
  Effect.gen(function* () {
    const org = yield* make()
    return Context.empty().pipe(
      Context.add(Org, org),
      // the port a directory import materialises units through
      Context.add(OrgProvisioning, org.provisioning),
    )
  }),
)
