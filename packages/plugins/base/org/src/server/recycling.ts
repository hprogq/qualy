import { Effect } from 'effect'
import { pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { NodeDeleted, NodeRestored } from '../actions.ts'
import { actorOf, type OrgBasics } from './basics.ts'
import {
  countDeletedNodes,
  deletedNodes,
  deleteNode as deleteNodeRow,
  hasChildren,
  lockTenant,
  namesAbove,
  nodesById,
  oneDeletedNode,
  oneNode,
  restoreNode as restoreNodeRow,
  ruleExists,
} from './db.ts'
import type { OrgDeps } from './deps.ts'
import {
  type DeleteNodeError,
  nodeConstraints,
  NodeHasChildren,
  NodeInUse,
  NodeIsRoot,
  NodeNotFound,
  NodeParentDeleted,
  type RestoreNodeError,
  RuleViolation,
} from './errors.ts'

// Units taken out of the tree, and put back into it.

export interface DeletedNode {
  readonly id: string
  readonly name: string
  readonly orgTypeId: string
  /** the units it stood under, from the root down */
  readonly above: readonly string[]
  /** whether the unit it stood right under is in the bin too, and comes back first */
  readonly parentDeleted: boolean
  readonly deletedAt: Date
}

export interface Recycling {
  readonly deleteNode: (
    tenantId: string,
    nodeId: string,
    as: Principal,
    /**
     * Whether anything still stands on the unit - people, grants in force,
     * a round under way. The row is kept, so no foreign key answers this
     * any more; the plugins that own those things do, and org cannot see
     * them, so whoever calls says how to ask. Required on purpose: a
     * caller that forgot would take a unit away from under the people at it.
     * Run inside the delete's locked transaction, so its queries should
     * join the caller's transaction rather than open their own.
     */
    held: Effect.Effect<boolean>,
  ) => Effect.Effect<void, DeleteNodeError>
  /**
   * Several at once, every one of them or none. A unit may go together with
   * everything under it, as long as all of that is among them.
   */
  readonly deleteNodes: (
    tenantId: string,
    nodeIds: readonly string[],
    as: Principal,
    heldAt: (nodeId: string) => Effect.Effect<boolean>,
  ) => Effect.Effect<void, DeleteNodeError>
  /** the units taken out of the structure; the tenant's to read, at the root */
  readonly listDeletedNodes: (
    tenantId: string,
    as: Principal,
    asked: { page: number; limit: number },
  ) => Effect.Effect<{ items: readonly DeletedNode[]; total: number; page: number }, AccessDenied>
  readonly restoreNode: (
    tenantId: string,
    nodeId: string,
    as: Principal,
  ) => Effect.Effect<void, RestoreNodeError>
}

export const makeRecycling = (deps: OrgDeps, { write, atRoot }: OrgBasics): Recycling => {
  const { withDb, rbac, audit } = deps

  const deleteNode = Effect.fn('Org.deleteNode')(function* (
    tenantId: string,
    nodeId: string,
    as: Principal,
    held: Effect.Effect<boolean>,
  ) {
    yield* write(tenantId, nodeId, as, (node) =>
      Effect.gen(function* () {
        if (!node.parentId) return yield* new NodeIsRoot()
        const children = yield* hasChildren(tenantId, nodeId)
        if (children) return yield* new NodeHasChildren()
        // Asked under the lock: the reporters' queries join this transaction,
        // so they read what the writes serialized behind the same lock left.
        // Asked before it, a person placed or a grant made in the gap stood
        // on a unit that was binned a moment later, and no foreign key
        // objects to a row that is only marked deleted.
        if (yield* held) return yield* new NodeInUse()
        // Taken out of the structure, not dropped: what merely remembers the
        // unit keeps a row to remember.
        yield* deleteNodeRow(tenantId, nodeId)
        yield* audit.record(NodeDeleted, {
          tenantId,
          actor: actorOf(as),
          target: { id: node.id, label: node.name },
          details: {},
        })
      }),
    )
  })

  const deleteNodes = Effect.fn('Org.deleteNodes')(function* (
    tenantId: string,
    nodeIds: readonly string[],
    as: Principal,
    heldAt: (nodeId: string) => Effect.Effect<boolean>,
  ) {
    yield* withDb(
      transaction(
        Effect.gen(function* () {
          const depthOf = new Map(
            (yield* nodesById(tenantId, nodeIds)).map((node) => [node.id, node.depth]),
          )
          // the lowest first, so that what stands under a unit has gone before it
          const ordered = [...new Set(nodeIds)].toSorted(
            (a, b) => (depthOf.get(b) ?? 0) - (depthOf.get(a) ?? 0),
          )
          for (const nodeId of ordered) yield* deleteNode(tenantId, nodeId, as, heldAt(nodeId))
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  })

  const listDeletedNodes = Effect.fn('Org.listDeletedNodes')(function* (
    tenantId: string,
    as: Principal,
    asked: { page: number; limit: number },
  ) {
    return yield* withDb(
      Effect.gen(function* () {
        yield* atRoot(tenantId, as)
        const total = yield* countDeletedNodes(tenantId).pipe(Effect.orDie)
        const { page, offset } = pageWindow(asked.page, asked.limit, total)
        const rows = yield* deletedNodes(tenantId, { offset, limit: asked.limit }).pipe(
          Effect.orDie,
        )
        const above = yield* namesAbove(
          tenantId,
          rows.map(({ id }) => id),
        ).pipe(Effect.orDie)
        const items = rows.map((row) => ({
          id: row.id,
          name: row.name,
          orgTypeId: row.orgTypeId,
          above: above.get(row.id)!,
          parentDeleted: row.parentDeletedAt !== null,
          deletedAt: new Date(row.deletedAt!),
        }))
        return { items, total, page }
      }),
    )
  })

  /**
   * Puts a unit back where it stood.
   *
   * The structure may have moved on while it was away, so what a new unit is
   * asked is asked again: the unit it stood under is still standing, and the
   * kinds still fit. Whether somebody has taken its name is the index's to
   * decide - the partial unique index counts it again the moment it is back.
   */
  const restoreNode = Effect.fn('Org.restoreNode')(function* (
    tenantId: string,
    nodeId: string,
    as: Principal,
  ) {
    // Refused before the lock, like every other structural write. Somebody
    // who manages no part of the structure gets the same answer for every
    // id, so the refusal says nothing about what is in the bin; a manager is
    // then held to the unit the node would return under. The checks inside
    // are the authoritative ones.
    if (!(yield* rbac.hasPermission(as, 'org.tree.manage'))) {
      return yield* new AccessDenied({ reason: 'not allowed to restore units' })
    }
    const seen = yield* withDb(oneDeletedNode(tenantId, nodeId)).pipe(Effect.orDie)
    if (!seen || seen.parentId === null) return yield* new NodeNotFound()
    yield* rbac.requireAt(as, 'org.tree.manage', seen.parentId)
    yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          const gone = yield* oneDeletedNode(tenantId, nodeId)
          if (!gone || gone.parentId === null) return yield* new NodeNotFound()
          const parent = yield* oneNode(tenantId, gone.parentId)
          if (!parent) return yield* new NodeParentDeleted()
          yield* rbac.requireAt(as, 'org.tree.manage', parent.id)
          if (!(yield* ruleExists(tenantId, parent.orgTypeId, gone.orgTypeId))) {
            return yield* new RuleViolation({
              reason: 'parent-child type combination is no longer allowed by the rules',
            })
          }
          yield* restoreNodeRow(tenantId, nodeId)
          yield* audit.record(NodeRestored, {
            tenantId,
            actor: actorOf(as),
            target: { id: gone.id, label: gone.name },
            organizationId: gone.id,
            details: {},
          })
        }),
      ),
    ).pipe(
      translateConstraints(nodeConstraints),
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )
  })

  return {
    deleteNode,

    deleteNodes,

    listDeletedNodes,

    restoreNode,
  }
}
