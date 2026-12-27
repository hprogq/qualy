import { Effect } from 'effect'
import type { AuditActor } from '@qualy/audit-contract'
import { transaction } from '@qualy/plugin-database/server'
import { failedWith, translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { NodeDeleted } from '../actions.ts'
import { coveredBy, type ResolvedScope, subtreeCoveredBy } from '../coverage.ts'
import {
  hasChildren,
  lockTenant,
  nodesById,
  oneNode,
  oneType,
  purgeNode,
  readSnapshot,
  rootNode,
} from './db.ts'
import type { OrgDeps } from './deps.ts'
import {
  nodeConstraints,
  NodeHasChildren,
  NodeInUse,
  NodeIsRoot,
  NodeNotFound,
  typeConstraints,
} from './errors.ts'
import type { NodeRow } from './model.ts'

// What every change of the tree does alike: the lock, the authority asked
// again under it, and what the caller may see of the answer.

/** who acted; org's closure cannot see users, so the trail's read side names them */
export const actorOf = (as: Principal): AuditActor => ({ kind: 'user', userId: as.userId })

export const orgBasics = (deps: OrgDeps) => {
  const { withDb, rbac, audit } = deps

  /**
   * What postgres says when a row is still pointed at.
   *
   * Two codes, not one: a RESTRICT foreign key raises 23001 and a NO ACTION
   * one raises 23503, and which of them a plugin above this chose is not
   * something this plugin should have to know.
   */
  const STILL_REFERENCED = ['23001', '23503']

  // the shape every structural write shares: lock the tenant, find the node,
  // re-decide authorization on the locked connection, then write
  const write = <A, E, R>(
    tenantId: string,
    nodeId: string,
    as: Principal,
    body: (node: NodeRow) => Effect.Effect<A, E, R>,
  ) =>
    // Refuse before taking the lock. The check inside the transaction is the
    // authoritative one, because a concurrent move can re-anchor the target
    // between the two; this one only stops an unauthorized caller from
    // serializing every structural write of the tenant behind them first.
    rbac.requireAt(as, 'org.tree.manage', nodeId).pipe(
      Effect.andThen(
        withDb(
          transaction(
            Effect.gen(function* () {
              yield* lockTenant(tenantId)
              const node = yield* oneNode(tenantId, nodeId)
              if (!node) return yield* new NodeNotFound()
              // re-decided under the lock: the pre-check ran before it, and the
              // target may have been re-anchored since
              yield* rbac.requireAt(as, 'org.tree.manage', nodeId)
              return yield* body(node)
            }),
          ),
        ),
      ),
      translateConstraints(nodeConstraints),
      // a statement that fails for a reason no constraint names is nobody's
      // decision, so it leaves the error channel here rather than widening
      // every caller's error type
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )

  // types and rules are tenant-wide, so authority is proved at the root rather
  // than at a node: there is no node for a type to be managed at
  const atRoot = Effect.fn('Org.atRoot')(function* (tenantId: string, as: Principal) {
    const root = yield* rootNode(tenantId).pipe(Effect.orDie)
    if (!root) return yield* Effect.die(new Error(`tenant ${tenantId} has no root node`))
    yield* rbac.requireAt(as, 'org.tree.manage', root.id)
  })

  const writeAtRoot = <A, E, R>(
    tenantId: string,
    as: Principal,
    body: () => Effect.Effect<A, E, R>,
  ) =>
    // Refused before the lock as well, the way node writes are: the check
    // inside is the authoritative one, this one keeps a caller who may not
    // manage the structure from queueing every structural write of the
    // tenant behind a request that was never going to be allowed.
    withDb(atRoot(tenantId, as)).pipe(
      Effect.andThen(
        withDb(
          transaction(
            Effect.gen(function* () {
              yield* lockTenant(tenantId)
              yield* atRoot(tenantId, as)
              return yield* body()
            }),
          ),
        ),
      ),
      translateConstraints(typeConstraints),
      // a statement that fails for a reason no constraint names is nobody's
      // decision, so it leaves the error channel here rather than widening
      // every caller's error type
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )

  // a read: no constraint can fire, so dying here keeps the caller's error
  // type narrow without hiding anything translatable
  const typeOf = (tenantId: string, typeId: string) => oneType(tenantId, typeId).pipe(Effect.orDie)

  // Anchors resolved against node paths, on the caller's connection.
  //
  // An anchor whose node has vanished drops out rather than raising: a grant
  // pointing at a deleted node grants nothing, and failing the whole read
  // because of one stale grant would be worse than fail-closed.
  const resolveScope = Effect.fn('Org.resolveScope')(function* (
    tenantId: string,
    as: Principal,
    code: string,
  ) {
    // Every method here takes a tenant and a principal, and the rows come from
    // the argument while the authority comes from the principal. Those must be
    // the same tenant or the two halves of one decision are about different
    // places: a tenant-wide administrator of A passed B's id read B's tree.
    //
    // The api never gets this wrong - the handlers pass principal.tenantId -
    // so this is a defect rather than a refusal: nothing a caller can send
    // produces it, and answering "not found" would hide a wiring mistake.
    if (tenantId !== as.tenantId) {
      return yield* Effect.die(
        new Error(
          `org was asked about tenant ${tenantId} by a principal of ${as.tenantId}; ` +
            'the tenant must come from the principal',
        ),
      )
    }
    const scope = yield* rbac.listAuthorizedScope(as, code)
    if (scope.tenantWide) return { tenantWide: true, anchors: [] } satisfies ResolvedScope
    if (scope.anchors.length === 0) {
      return { tenantWide: false, anchors: [] } satisfies ResolvedScope
    }
    const found = yield* nodesById(
      tenantId,
      scope.anchors.map((anchor) => anchor.orgNodeId),
    ).pipe(Effect.orDie)
    const byId = new Map(found.map((node) => [node.id, node]))
    return {
      tenantWide: false,
      anchors: scope.anchors.flatMap((anchor) => {
        const node = byId.get(anchor.orgNodeId)
        return node ? [{ id: node.id, path: node.path, coverage: anchor.coverage }] : []
      }),
    } satisfies ResolvedScope
  })

  /** every read projection runs in one snapshot; see readSnapshotQuery */
  const readInSnapshot = <A, E, R>(body: () => Effect.Effect<A, E, R>) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* readSnapshot
          return yield* body()
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))

  const withFlags = (node: NodeRow, manageScope: ResolvedScope, readScope: ResolvedScope) => ({
    ...node,
    // manageable covers single-node mutations; a move relocates the whole
    // subtree and needs subtree coverage, so they are separate answers
    manageable: coveredBy(manageScope, node),
    subtreeManageable: subtreeCoveredBy(manageScope, node),
    // Whether the answer carries what is UNDER this node, or only the node
    // itself: a self anchor yields the one node it names, and a reader
    // cannot tell that from a unit that genuinely holds nothing. Saying so
    // is what lets a screen keep an emptiness it cannot see from reading as
    // one it can.
    subtreeVisible: subtreeCoveredBy(readScope, node),
  })

  /**
   * The row a write leaves behind, read on the writing connection.
   *
   * Not through readNode: that resolves org.tree.read, which is a separate
   * catalog entry from the org.tree.manage the write proved. A caller holding
   * manage alone used to receive ORG_NODE_NOT_FOUND for a rename that had
   * already committed - a response contradicting durable state. Reading it
   * here also keeps the answer inside the tenant lock, so it describes what
   * this transaction wrote rather than what the next one did.
   */
  const writtenNode = Effect.fn('Org.writtenNode')(function* (
    tenantId: string,
    nodeId: string,
    as: Principal,
  ) {
    // the row exists: this runs under the lock the write took, after the write
    const node = (yield* oneNode(tenantId, nodeId).pipe(Effect.orDie))!
    return withFlags(
      node,
      yield* resolveScope(tenantId, as, 'org.tree.manage'),
      yield* resolveScope(tenantId, as, 'org.tree.read'),
    )
  })

  /** the same for several, in the order asked for, the caller's reach resolved once */
  const writtenNodes = Effect.fn('Org.writtenNodes')(function* (
    tenantId: string,
    nodeIds: readonly string[],
    as: Principal,
  ) {
    const found = new Map(
      (yield* nodesById(tenantId, nodeIds).pipe(Effect.orDie)).map((node) => [node.id, node]),
    )
    const manageScope = yield* resolveScope(tenantId, as, 'org.tree.manage')
    const readScope = yield* resolveScope(tenantId, as, 'org.tree.read')
    return nodeIds.map((id) => withFlags(found.get(id)!, manageScope, readScope))
  })

  /**
   * Undoes the creation of a unit nothing has used: the row is dropped, not
   * binned - there is nothing to remember and nothing to put back.
   */
  const purgeUnused = Effect.fn('Org.purgeUnused')(function* (
    tenantId: string,
    nodeId: string,
    as: Principal,
  ) {
    yield* write(tenantId, nodeId, as, (node) =>
      Effect.gen(function* () {
        if (!node.parentId) return yield* new NodeIsRoot()
        if (yield* hasChildren(tenantId, nodeId)) return yield* new NodeHasChildren()
        yield* purgeNode(tenantId, nodeId)
        yield* audit.record(NodeDeleted, {
          tenantId,
          actor: actorOf(as),
          target: { id: node.id, label: node.name },
          details: {},
        })
      }),
    ).pipe(
      // Any foreign key, not only the ones this plugin can name.
      //
      // A named map cannot keep up: a plugin above this one may point at a
      // node (a round's management boundary does), and org must not learn
      // that plugin's constraint names to answer for it - the dependency
      // runs the other way. Deleting a node is the one place where every
      // reference means the same thing to a reader, so the sqlstate itself
      // is the answer: something is still using it.
      //
      // The whole cause, not the failure: an unnamed constraint has already
      // become a defect by the time it gets here, which is exactly the 500
      // this is here to prevent.
      Effect.catchCause((cause) =>
        STILL_REFERENCED.some((sqlstate) => failedWith(cause, sqlstate))
          ? new NodeInUse()
          : Effect.failCause(cause),
      ),
    )
  })

  return {
    write,
    atRoot,
    writeAtRoot,
    typeOf,
    resolveScope,
    readInSnapshot,
    withFlags,
    writtenNode,
    writtenNodes,
    purgeUnused,
  }
}

export type OrgBasics = ReturnType<typeof orgBasics>
