import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { ChildrenOrdered, NodeCreated, NodeMoved, NodeRetyped, NodeUpdated } from '../actions.ts'
import { coveredBy, subtreeCoveredBy } from '../coverage.ts'
import { actorOf, type OrgBasics } from './basics.ts'
import {
  incompatibleChildTypes,
  insertNode,
  insertNodes,
  listRules,
  listTypes,
  lockTenant,
  moveSubtree,
  namesTaken,
  type NewNode,
  nextOrderUnder,
  nodesById,
  oneNode,
  oneType,
  orderChildren,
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
  NodeConflict,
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
  /** several at once: every one of them, or none */
  readonly changeNodeTypes: (
    tenantId: string,
    nodeIds: readonly string[],
    newTypeId: string,
    as: Principal,
  ) => Effect.Effect<readonly NodeView[], ChangeNodeTypeError>
  readonly renameNode: (
    tenantId: string,
    nodeId: string,
    name: string,
    as: Principal,
  ) => Effect.Effect<NodeView, UpdateNodeError>
  /** the units under one in this order, or back by name when none is given */
  readonly orderChildren: (
    tenantId: string,
    nodeId: string,
    childIds: readonly string[] | null,
    as: Principal,
  ) => Effect.Effect<void, UpdateNodeError>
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
  /** several of one kind under one unit, by their names */
  readonly createNodes: (
    tenantId: string,
    input: { parentId: string; orgTypeId: string; names: readonly string[] },
    as: Principal,
  ) => Effect.Effect<readonly NodeView[], CreateNodeError>
  /**
   * Units made after ones that stand already: the same kinds, one under
   * another as they are there, each under the name given for it. The people
   * and the duties at the ones copied stay where they are.
   */
  readonly copyNodes: (
    tenantId: string,
    input: {
      parentId: string
      units: readonly { sourceId: string; name: string }[]
    },
    as: Principal,
  ) => Effect.Effect<readonly NodeView[], CreateNodeError>
  readonly moveNode: (
    tenantId: string,
    nodeId: string,
    newParentId: string,
    as: Principal,
  ) => Effect.Effect<NodeView, MoveNodeError>
  /** several at once: every one of them, or none */
  readonly moveNodes: (
    tenantId: string,
    nodeIds: readonly string[],
    newParentId: string,
    as: Principal,
  ) => Effect.Effect<readonly NodeView[], MoveNodeError>
  /** what a move is asked before it is made: whether it may be, as far as authority goes */
  readonly mayMove: (
    tenantId: string,
    nodeIds: readonly string[],
    newParentId: string,
    as: Principal,
  ) => Effect.Effect<void, NodeNotFound | AccessDenied>
}

/** names said twice in one request, or taken already */
const repeated = (names: readonly string[]) => names.filter((name, at) => names.indexOf(name) < at)

export const makeNodeChanges = (
  deps: OrgDeps,
  { write, resolveScope, writtenNode, writtenNodes }: OrgBasics,
): NodeChanges => {
  const { withDb, rbac, placement, audit } = deps

  /** several writes as one: each joins this transaction, and one refused undoes them all */
  const together = <A, E, R>(work: Effect.Effect<A, E, R>) => withDb(transaction(work))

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
          const before = yield* oneType(tenantId, node.orgTypeId)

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
            details: {
              fromOrgTypeId: node.orgTypeId,
              toOrgTypeId: newTypeId,
              changes: [{ field: 'type', from: before?.name ?? null, to: type.name }],
            },
          })
          return yield* writtenNode(tenantId, nodeId, as)
        }),
      ),
    ).pipe(
      translateConstraints(nodeConstraints),
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )
  })

  const changeNodeTypes = Effect.fn('Org.changeNodeTypes')(function* (
    tenantId: string,
    nodeIds: readonly string[],
    newTypeId: string,
    as: Principal,
  ) {
    return yield* together(
      Effect.forEach([...new Set(nodeIds)], (nodeId) =>
        changeNodeType(tenantId, nodeId, newTypeId, as),
      ),
    )
  })

  const renameNode = Effect.fn('Org.renameNode')(function* (
    tenantId: string,
    nodeId: string,
    name: string,
    as: Principal,
  ) {
    return yield* write(tenantId, nodeId, as, (node) =>
      Effect.gen(function* () {
        if (node.name !== name) {
          yield* updateNodeFields(tenantId, nodeId, { name })
          yield* audit.record(NodeUpdated, {
            tenantId,
            actor: actorOf(as),
            target: { id: node.id, label: name },
            organizationId: node.id,
            details: { changes: [{ field: 'name', from: node.name, to: name }] },
          })
        }
        return yield* writtenNode(tenantId, nodeId, as)
      }),
    )
  })

  const reorder = Effect.fn('Org.orderChildren')(function* (
    tenantId: string,
    nodeId: string,
    childIds: readonly string[] | null,
    as: Principal,
  ) {
    yield* write(tenantId, nodeId, as, (node) =>
      Effect.gen(function* () {
        yield* orderChildren(tenantId, nodeId, childIds)
        yield* audit.record(ChildrenOrdered, {
          tenantId,
          actor: actorOf(as),
          target: { id: node.id, label: node.name },
          organizationId: node.id,
          details: {},
        })
      }),
    )
  })

  const madeEvent = (
    tenantId: string,
    as: Principal,
    id: string,
    name: string,
    at: { parent: { id: string; name: string }; type: { id: string; name: string } },
  ) => ({
    tenantId,
    actor: actorOf(as),
    target: { id, label: name },
    organizationId: id,
    details: {
      parentId: at.parent.id,
      orgTypeId: at.type.id,
      changes: [
        { field: 'parent', from: null, to: at.parent.name },
        { field: 'type', from: null, to: at.type.name },
      ],
    },
  })

  const createNode = Effect.fn('Org.createNode')(function* (
    tenantId: string,
    input: {
      parentId: string
      orgTypeId: string
      name: string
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
          sortOrder: input.sortOrder ?? (yield* nextOrderUnder(tenantId, parent.id)),
        })
        yield* audit.record(
          NodeCreated,
          madeEvent(tenantId, as, created.id, input.name, {
            parent: { id: parent.id, name: parent.name },
            type: { id: type.id, name: type.name },
          }),
        )
        // What the creator may do with what they just made, asked rather
        // than assumed. Authority over the PARENT is what let them create
        // it, and a self anchor covers exactly the parent - so the answer
        // is often no, and the screen used to offer a rename and a move
        // that the next request refuses.
        return yield* writtenNode(tenantId, created.id, as)
      }),
    )
  })

  const createNodes = Effect.fn('Org.createNodes')(function* (
    tenantId: string,
    input: { parentId: string; orgTypeId: string; names: readonly string[] },
    as: Principal,
  ) {
    return yield* write(tenantId, input.parentId, as, (parent) =>
      Effect.gen(function* () {
        const type = yield* oneType(tenantId, input.orgTypeId)
        if (!type) return yield* new TypeNotFound()
        if (!(yield* ruleExists(tenantId, parent.orgTypeId, input.orgTypeId))) {
          return yield* new RuleViolation({
            reason: 'parent-child type combination is not allowed by the rules',
          })
        }
        // Said with the names, all of them: the index would name one, and the
        // reader who typed forty would correct them one refusal at a time.
        const twice = [
          ...repeated(input.names),
          ...(yield* namesTaken(tenantId, parent.id, input.names)),
        ]
        if (twice.length > 0) return yield* new NodeConflict({ names: [...new Set(twice)] })
        const next = yield* nextOrderUnder(tenantId, parent.id)
        const made = yield* insertNodes(
          tenantId,
          input.names.map((name, at) => ({
            parent,
            orgTypeId: type.id,
            name,
            sortOrder: next === 0 ? 0 : next + at,
          })),
        )
        yield* audit.recordAll(
          NodeCreated,
          made.map(({ id, name }) => madeEvent(tenantId, as, id, name, { parent, type })),
        )
        return yield* writtenNodes(
          tenantId,
          made.map(({ id }) => id),
          as,
        )
      }),
    )
  })

  const copyNodes = Effect.fn('Org.copyNodes')(function* (
    tenantId: string,
    input: { parentId: string; units: readonly { sourceId: string; name: string }[] },
    as: Principal,
  ) {
    return yield* write(tenantId, input.parentId, as, (parent) =>
      Effect.gen(function* () {
        const named = new Map(input.units.map(({ sourceId, name }) => [sourceId, name]))
        const readScope = yield* resolveScope(tenantId, as, 'org.tree.read')
        const sources = (yield* nodesById(tenantId, [...named.keys()])).toSorted(
          (a, b) => a.depth - b.depth || a.sortOrder - b.sortOrder,
        )
        // one that is gone and one the caller cannot see answer the same
        if (
          sources.length < named.size ||
          sources.some((source) => !coveredBy(readScope, source))
        ) {
          return yield* new NodeNotFound()
        }
        const placeOf = new Map(sources.map((source, at) => [source.id, at]))
        const heads = sources.filter(
          (source) => source.parentId === null || !placeOf.has(source.parentId),
        )
        // Making a unit under another asks for authority over that other one.
        // Under units made here it has to come from above them, since nobody
        // holds anything over a unit that did not exist a moment ago.
        if (heads.length < sources.length) {
          const manageScope = yield* resolveScope(tenantId, as, 'org.tree.manage')
          if (!subtreeCoveredBy(manageScope, parent)) {
            return yield* new AccessDenied({ reason: 'not allowed to manage what is under here' })
          }
        }
        const allowed = new Set(
          (yield* listRules(tenantId)).map((rule) => `${rule.parentTypeId}/${rule.childTypeId}`),
        )
        if (heads.some((head) => !allowed.has(`${parent.orgTypeId}/${head.orgTypeId}`))) {
          return yield* new RuleViolation({
            reason: 'parent-child type combination is not allowed by the rules',
          })
        }
        // names are looked at by the unit each will stand under
        const under = new Map<string, string[]>()
        for (const source of sources) {
          const above =
            source.parentId !== null && placeOf.has(source.parentId) ? source.parentId : ''
          under.set(above, [...(under.get(above) ?? []), named.get(source.id)!])
        }
        const twice = [...under.values()].flatMap(repeated)
        twice.push(
          ...(yield* namesTaken(
            tenantId,
            parent.id,
            heads.map((head) => named.get(head.id)!),
          )),
        )
        if (twice.length > 0) return yield* new NodeConflict({ names: [...new Set(twice)] })
        const next = yield* nextOrderUnder(tenantId, parent.id)
        const made = yield* insertNodes(
          tenantId,
          sources.map((source): NewNode => {
            const above = source.parentId === null ? undefined : placeOf.get(source.parentId)
            return {
              parent: above ?? parent,
              orgTypeId: source.orgTypeId,
              name: named.get(source.id)!,
              // the order the ones copied stand in, among themselves
              sortOrder:
                above !== undefined
                  ? source.sortOrder
                  : next === 0
                    ? 0
                    : next + heads.indexOf(source),
            }
          }),
        )
        const types = new Map((yield* listTypes(tenantId)).map((type) => [type.id, type]))
        yield* audit.recordAll(
          NodeCreated,
          made.map((node, at) => {
            const source = sources[at]!
            const above = source.parentId === null ? undefined : placeOf.get(source.parentId)
            return madeEvent(tenantId, as, node.id, node.name, {
              parent: above === undefined ? parent : made[above]!,
              type: types.get(source.orgTypeId)!,
            })
          }),
        )
        return yield* writtenNodes(
          tenantId,
          heads.map((head) => made[placeOf.get(head.id)!]!.id),
          as,
        )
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

          // it stands there already
          if (newParent.id === node.parentId) return yield* writtenNode(tenantId, nodeId, as)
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
            // an order is among siblings, and these are others
            sortOrder: yield* nextOrderUnder(tenantId, newParentId),
          })
          const parentBefore = yield* oneNode(tenantId, node.parentId)
          yield* audit.record(NodeMoved, {
            tenantId,
            actor: actorOf(as),
            target: { id: node.id, label: node.name },
            organizationId: node.id,
            details: {
              fromParentId: node.parentId,
              toParentId: newParent.id,
              changes: [{ field: 'parent', from: parentBefore?.name ?? null, to: newParent.name }],
            },
          })
          return yield* writtenNode(tenantId, nodeId, as)
        }),
      ),
    ).pipe(
      translateConstraints(nodeConstraints),
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )
  })

  /** the ones nearest the root first: a unit and one of its own can both be among them */
  const fromTheTop = Effect.fn('Org.fromTheTop')(function* (
    tenantId: string,
    nodeIds: readonly string[],
  ) {
    const depthOf = new Map(
      (yield* nodesById(tenantId, nodeIds).pipe(Effect.orDie)).map((node) => [node.id, node.depth]),
    )
    return [...new Set(nodeIds)].toSorted((a, b) => (depthOf.get(a) ?? 0) - (depthOf.get(b) ?? 0))
  })

  const moveNodes = Effect.fn('Org.moveNodes')(function* (
    tenantId: string,
    nodeIds: readonly string[],
    newParentId: string,
    as: Principal,
  ) {
    return yield* together(
      Effect.flatMap(fromTheTop(tenantId, nodeIds), (ordered) =>
        Effect.forEach(ordered, (nodeId) => moveNode(tenantId, nodeId, newParentId, as)),
      ),
    )
  })

  const mayMove = Effect.fn('Org.mayMove')(function* (
    tenantId: string,
    nodeIds: readonly string[],
    newParentId: string,
    as: Principal,
  ) {
    yield* withDb(
      Effect.gen(function* () {
        const scope = yield* resolveScope(tenantId, as, 'org.tree.manage')
        const wanted = [...new Set([...nodeIds, newParentId])]
        const found = yield* nodesById(tenantId, wanted).pipe(Effect.orDie)
        if (found.length < wanted.length) return yield* new NodeNotFound()
        for (const node of found) {
          const may =
            node.id === newParentId ? coveredBy(scope, node) : subtreeCoveredBy(scope, node)
          if (!may) return yield* new AccessDenied({ reason: 'not allowed to move this subtree' })
        }
      }),
    )
  })

  return {
    changeNodeType,
    changeNodeTypes,
    renameNode,
    orderChildren: reorder,
    createNode,
    createNodes,
    copyNodes,
    moveNode,
    moveNodes,
    mayMove,
  }
}
