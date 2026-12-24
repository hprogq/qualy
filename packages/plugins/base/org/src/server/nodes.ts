import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { NodeCreated, NodeMoved, NodeRetyped, NodeUpdated } from '../actions.ts'
import { coveredBy, subtreeCoveredBy } from '../coverage.ts'
import { actorOf, type OrgBasics } from './basics.ts'
import {
  incompatibleChildTypes,
  insertNode,
  lockTenant,
  moveSubtree,
  oneNode,
  oneType,
  ruleExists,
  setNodeType,
  updateNodeFields,
} from './db.ts'
import type { OrgDeps } from './deps.ts'
import {
  AssignmentIncompatible,
  type ChangeNodeTypeError,
  type CreateNodeError,
  InvalidMove,
  type MoveNodeError,
  nodeConstraints,
  NodeIsRoot,
  NodeNotFound,
  PlacementBlocked,
  RuleViolation,
  TypeNotFound,
  type UpdateNodeError,
} from './errors.ts'
import type { NodeView } from './model.ts'

// Units: made, renamed, retyped and moved.

export interface NodeChanges {
  readonly changeNodeType: (
    tenantId: string,
    nodeId: string,
    newTypeId: string,
    as: Principal,
  ) => Effect.Effect<NodeView, ChangeNodeTypeError>
  readonly updateNode: (
    tenantId: string,
    nodeId: string,
    fields: { name?: string; sortOrder?: number },
    as: Principal,
  ) => Effect.Effect<NodeView, UpdateNodeError>
  readonly createNode: (
    tenantId: string,
    input: {
      parentId: string
      orgTypeId: string
      name: string
      sortOrder?: number
    },
    as: Principal,
  ) => Effect.Effect<NodeView, CreateNodeError>
  readonly moveNode: (
    tenantId: string,
    nodeId: string,
    newParentId: string,
    as: Principal,
    newSortOrder?: number,
  ) => Effect.Effect<NodeView, MoveNodeError>
}

export const makeNodeChanges = (
  deps: OrgDeps,
  { write, resolveScope, writtenNode }: OrgBasics,
): NodeChanges => {
  const { withDb, rbac, placement, audit } = deps

  const changeNodeType = Effect.fn('Org.changeNodeType')(function* (
    tenantId: string,
    nodeId: string,
    newTypeId: string,
    as: Principal,
  ) {
    // the transaction itself can fail on BEGIN or COMMIT. That is the pool
    // being unreachable rather than a decision this caller makes, so it dies
    // as a 500 instead of joining the failures a handler chooses between
    // Refuse before taking the lock, the way the field writes already do:
    // the check inside is the authoritative one, and this one only stops an
    // unauthorized caller from serializing every structural write of the
    // tenant behind them - and from learning whether a node exists by which
    // refusal comes back.
    yield* rbac.requireAt(as, 'org.tree.manage', nodeId)
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          // first statement, always: it serializes this tenant's structural
          // writes against rbac's and auth's
          yield* lockTenant(tenantId)

          const node = yield* oneNode(tenantId, nodeId)
          if (!node) return yield* new NodeNotFound()
          // The root keeps its type for life. Its specialness lives in the
          // structure - parent is null - not in a name or a marker, and the
          // type it stands on is how "the tenant's root type" is found at
          // all: re-typing it would cut the one thread that identifies it.
          if (node.parentId === null) return yield* new NodeIsRoot()

          // re-decided under the lock rather than trusted from the router: a
          // concurrent move can have re-anchored the target since that check
          yield* rbac.requireAt(as, 'org.tree.manage', nodeId)

          if (node.orgTypeId === newTypeId) return yield* writtenNode(tenantId, nodeId, as)
          const type = yield* oneType(tenantId, newTypeId)
          if (!type) return yield* new TypeNotFound()

          if (node.parentId) {
            const parent = (yield* oneNode(tenantId, node.parentId))!
            if (!(yield* ruleExists(tenantId, parent.orgTypeId, newTypeId))) {
              return yield* new RuleViolation({
                reason: 'the new type is not allowed under the parent type',
              })
            }
          }

          const incompatible = yield* incompatibleChildTypes(tenantId, nodeId, newTypeId)
          if (incompatible.length > 0) {
            return yield* new RuleViolation({
              reason: 'existing children are incompatible with the new type',
            })
          }

          // both peers run on this transaction's connection because the
          // connection is in the fiber. Under cordis each took the caller's
          // handle as an argument, and forgetting it meant reading committed
          // state instead of what this transaction is about to commit.
          const blocking = yield* rbac.grantsBlockingOrgType(tenantId, nodeId, newTypeId)
          if (blocking.length > 0) {
            return yield* new AssignmentIncompatible({ assignmentCount: blocking.length })
          }

          // and the people standing here, who do not move when the node does
          const stranded = yield* placement.usersBlockingOrgType(tenantId, nodeId, newTypeId)
          if (stranded > 0) return yield* new PlacementBlocked({ userCount: stranded })

          yield* setNodeType(tenantId, nodeId, newTypeId)
          yield* audit.record(NodeRetyped, {
            tenantId,
            actor: actorOf(as),
            target: { id: node.id, label: node.name },
            organizationId: node.id,
            details: { fromOrgTypeId: node.orgTypeId, toOrgTypeId: newTypeId },
          })
          return yield* writtenNode(tenantId, nodeId, as)
        }),
      ),
    ).pipe(
      translateConstraints(nodeConstraints),
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )
  })

  const updateNode = Effect.fn('Org.updateNode')(function* (
    tenantId: string,
    nodeId: string,
    fields: { name?: string; sortOrder?: number },
    as: Principal,
  ) {
    return yield* write(tenantId, nodeId, as, (node) =>
      Effect.gen(function* () {
        yield* updateNodeFields(tenantId, nodeId, fields)
        yield* audit.record(NodeUpdated, {
          tenantId,
          actor: actorOf(as),
          target: { id: node.id, label: fields.name ?? node.name },
          organizationId: node.id,
          details: {
            fields: (['name', 'sortOrder'] as const).filter((field) => fields[field] !== undefined),
          },
        })
        return yield* writtenNode(tenantId, nodeId, as)
      }),
    )
  })

  const createNode = Effect.fn('Org.createNode')(function* (
    tenantId: string,
    input: {
      parentId: string
      orgTypeId: string
      name: string
      code?: string
      sortOrder?: number
    },
    as: Principal,
  ) {
    // authority over the parent, because creating a child mutates the parent
    return yield* write(tenantId, input.parentId, as, (parent) =>
      Effect.gen(function* () {
        const type = yield* oneType(tenantId, input.orgTypeId).pipe(Effect.orDie)
        if (!type) return yield* new TypeNotFound()
        const allowed = yield* ruleExists(tenantId, parent.orgTypeId, input.orgTypeId).pipe(
          Effect.orDie,
        )
        if (!allowed) {
          return yield* new RuleViolation({
            reason: 'parent-child type combination is not allowed by the rules',
          })
        }
        const created = yield* insertNode({
          tenantId,
          parentId: parent.id,
          parentPath: parent.path,
          parentDepth: parent.depth,
          orgTypeId: input.orgTypeId,
          name: input.name,
          sortOrder: input.sortOrder ?? 0,
        })
        yield* audit.record(NodeCreated, {
          tenantId,
          actor: actorOf(as),
          target: { id: created.id, label: input.name },
          organizationId: created.id,
          details: { parentId: parent.id, orgTypeId: input.orgTypeId },
        })
        // What the creator may do with what they just made, asked rather
        // than assumed. Authority over the PARENT is what let them create
        // it, and a self anchor covers exactly the parent - so the answer
        // is often no, and the screen used to offer a rename and a move
        // that the next request refuses.
        return yield* writtenNode(tenantId, created.id, as)
      }),
    )
  })

  /**
   * Relocating a node relocates everything beneath it.
   *
   * So this does not use the shared single-node check. The caller's authority
   * has to cover the WHOLE moved subtree, or a bare self anchor would let them
   * drag unmanaged descendants into a region they do manage and silently gain
   * authority over them. Both ends are checked: the subtree being moved, and
   * the parent receiving it.
   */
  const moveNode = Effect.fn('Org.moveNode')(function* (
    tenantId: string,
    nodeId: string,
    newParentId: string,
    as: Principal,
    newSortOrder?: number,
  ) {
    // as above: refused before the lock, re-decided under it. A move is
    // judged against both ends, and the one the caller is moving is the one
    // they must already be able to reach to be asking at all.
    yield* rbac.requireAt(as, 'org.tree.manage', nodeId)
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          if (nodeId === newParentId) {
            return yield* new InvalidMove({ reason: 'a node cannot become its own parent' })
          }
          const node = yield* oneNode(tenantId, nodeId)
          if (!node) return yield* new NodeNotFound()
          if (!node.parentId) return yield* new NodeIsRoot()
          const newParent = yield* oneNode(tenantId, newParentId)
          if (!newParent) return yield* new NodeNotFound()

          const manageScope = yield* resolveScope(tenantId, as, 'org.tree.manage')
          if (!subtreeCoveredBy(manageScope, node) || !coveredBy(manageScope, newParent)) {
            return yield* new AccessDenied({ reason: 'not allowed to move this subtree' })
          }

          if (newParent.id === node.parentId) {
            // same parent: a reorder, with no structural change to validate
            if (newSortOrder !== undefined) {
              yield* updateNodeFields(tenantId, nodeId, { sortOrder: newSortOrder })
              yield* audit.record(NodeUpdated, {
                tenantId,
                actor: actorOf(as),
                target: { id: node.id, label: node.name },
                organizationId: node.id,
                details: { fields: ['sortOrder'] },
              })
            }
            return yield* writtenNode(tenantId, nodeId, as)
          }
          if (newParent.path === node.path || newParent.path.startsWith(`${node.path}.`)) {
            return yield* new InvalidMove({ reason: 'a node cannot move into its own subtree' })
          }
          if (!(yield* ruleExists(tenantId, newParent.orgTypeId, node.orgTypeId))) {
            return yield* new RuleViolation({
              reason: 'parent-child type combination is not allowed by the rules',
            })
          }
          const newPath = `${newParent.path}.${node.path.split('.').at(-1)}`
          yield* moveSubtree({
            tenantId,
            nodeId,
            newParentId,
            oldPath: node.path,
            newPath,
            depthDelta: newParent.depth + 1 - node.depth,
          })
          if (newSortOrder !== undefined) {
            yield* updateNodeFields(tenantId, nodeId, { sortOrder: newSortOrder })
          }
          yield* audit.record(NodeMoved, {
            tenantId,
            actor: actorOf(as),
            target: { id: node.id, label: node.name },
            organizationId: node.id,
            details: { fromParentId: node.parentId, toParentId: newParent.id },
          })
          return yield* writtenNode(tenantId, nodeId, as)
        }),
      ),
    ).pipe(
      translateConstraints(nodeConstraints),
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )
  })

  return {
    changeNodeType,

    updateNode,

    createNode,

    moveNode,
  }
}
