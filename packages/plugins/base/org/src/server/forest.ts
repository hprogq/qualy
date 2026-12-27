import { Effect } from 'effect'
import type { NodeUsage, NodeUsageReport } from '@qualy/org-contract/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { byPath, coveredBy, forestRoots, forestShape, subtreeCoveredBy } from '../coverage.ts'
import type { OrgBasics } from './basics.ts'
import { childrenOutside, nodeCreatedAt, nodesById, oneNode, rootNode, subtree } from './db.ts'
import { NodeNotFound } from './errors.ts'
import type { NodeRow, NodeView } from './model.ts'

// The tree, as far as somebody may read it.

/** what stands on one unit */
export interface NodeStanding {
  readonly id: string
  readonly name: string
  readonly isRoot: boolean
  /** units right under it, those asked about together with it left out */
  readonly children: number
  readonly usage: readonly NodeUsage[]
}

export interface Forest {
  readonly readNode: (
    tenantId: string,
    nodeId: string,
    as: Principal,
  ) => Effect.Effect<NodeView, NodeNotFound | AccessDenied>
  /** one unit with what only its own page says of it */
  readonly readNodeCard: (
    tenantId: string,
    nodeId: string,
    as: Principal,
  ) => Effect.Effect<{ node: NodeView; createdAt: Date }, NodeNotFound | AccessDenied>
  /** what stands on units, for whoever may take them out of the structure */
  readonly nodesUsage: (
    tenantId: string,
    nodeIds: readonly string[],
    as: Principal,
    usageOf: NodeUsageReport,
  ) => Effect.Effect<readonly NodeStanding[], NodeNotFound | AccessDenied>
  readonly readForest: (
    tenantId: string,
    nodeId: string | undefined,
    as: Principal,
  ) => Effect.Effect<
    { roots: readonly string[]; nodes: readonly NodeView[] },
    NodeNotFound | AccessDenied
  >
}

export const makeForest = ({ resolveScope, readInSnapshot, withFlags }: OrgBasics): Forest => {
  const readNode = Effect.fn('Org.readNode')(function* (
    tenantId: string,
    nodeId: string,
    as: Principal,
  ) {
    return yield* readInSnapshot(() =>
      Effect.gen(function* () {
        const readScope = yield* resolveScope(tenantId, as, 'org.tree.read')
        const node = yield* oneNode(tenantId, nodeId).pipe(Effect.orDie)
        // not-found and not-covered answer the same on purpose: a caller
        // must not learn that a node they cannot see exists
        if (!node || !coveredBy(readScope, node)) return yield* new NodeNotFound()
        const manageScope = yield* resolveScope(tenantId, as, 'org.tree.manage')
        return withFlags(node, manageScope, readScope)
      }),
    )
  })

  return {
    readNode,

    readNodeCard: Effect.fn('Org.readNodeCard')(function* (
      tenantId: string,
      nodeId: string,
      as: Principal,
    ) {
      const node = yield* readNode(tenantId, nodeId, as)
      const made = yield* readInSnapshot(() => nodeCreatedAt(tenantId, nodeId).pipe(Effect.orDie))
      // gone in between: as much a missing one as if it had been asked later
      if (!made) return yield* new NodeNotFound()
      return { node, createdAt: new Date(made.createdAt) }
    }),

    nodesUsage: Effect.fn('Org.nodesUsage')(function* (
      tenantId: string,
      nodeIds: readonly string[],
      as: Principal,
      usageOf: NodeUsageReport,
    ) {
      const wanted = [...new Set(nodeIds)]
      return yield* readInSnapshot(() =>
        Effect.gen(function* () {
          const readScope = yield* resolveScope(tenantId, as, 'org.tree.read')
          const manageScope = yield* resolveScope(tenantId, as, 'org.tree.manage')
          const nodes = yield* nodesById(tenantId, wanted).pipe(Effect.orDie)
          // a unit is read as any other, so one the caller cannot see answers
          // as a missing one
          if (nodes.length < wanted.length || nodes.some((node) => !coveredBy(readScope, node))) {
            return yield* new NodeNotFound()
          }
          // What stands on a unit names people and who holds which duty there:
          // it is the delete's checklist, so it is the delete's authority that
          // opens it. Reading the tree does not reach those names anywhere else.
          if (nodes.some((node) => !coveredBy(manageScope, node))) {
            return yield* new AccessDenied({ reason: 'not allowed to manage this unit' })
          }
          // Counted rather than read from the caller's tree on purpose: a
          // reader whose reach ends at a unit is sent that unit alone, which
          // looks exactly like one with nothing under it.
          const children = yield* childrenOutside(tenantId, wanted).pipe(Effect.orDie)
          const byId = new Map(nodes.map((node) => [node.id, node]))
          return yield* Effect.forEach(wanted, (id) =>
            Effect.map(usageOf(tenantId, id), (usage) => ({
              id,
              name: byId.get(id)!.name,
              isRoot: byId.get(id)!.parentId === null,
              children: children.get(id) ?? 0,
              usage,
            })),
          )
        }),
      )
    }),

    readForest: Effect.fn('Org.readForest')(function* (
      tenantId: string,
      nodeId: string | undefined,
      as: Principal,
    ) {
      return yield* readInSnapshot(() =>
        Effect.gen(function* () {
          const readScope = yield* resolveScope(tenantId, as, 'org.tree.read')
          const manageScope = yield* resolveScope(tenantId, as, 'org.tree.manage')
          const branch = (path: string) => subtree(tenantId, path).pipe(Effect.orDie)

          let roots: string[] = []
          const nodes = new Map<string, NodeRow>()

          if (nodeId !== undefined) {
            const node = yield* oneNode(tenantId, nodeId).pipe(Effect.orDie)
            // not-found and not-covered are indistinguishable on purpose, and
            // the shared answer is a refusal: a client branching on 403 to
            // re-prompt for authorization must keep doing so
            if (!node || !coveredBy(readScope, node)) {
              return yield* new AccessDenied({ reason: 'not allowed to read this node' })
            }
            roots = [node.id]
            // the incident this guards: only a subtree anchor yields the
            // subtree. A self anchor yields the one node it names.
            const slice = subtreeCoveredBy(readScope, node) ? yield* branch(node.path) : [node]
            for (const each of slice) nodes.set(each.id, each)
          } else if (readScope.tenantWide) {
            const root = yield* rootNode(tenantId).pipe(Effect.orDie)
            if (root) {
              roots = [root.id]
              for (const each of yield* branch(root.path)) nodes.set(each.id, each)
            }
          } else {
            const shape = forestShape(readScope)
            for (const anchor of shape.subtrees) {
              for (const each of yield* branch(anchor.path)) nodes.set(each.id, each)
            }
            for (const anchor of shape.selves) {
              const node = yield* oneNode(tenantId, anchor.id).pipe(Effect.orDie)
              if (node) nodes.set(node.id, node)
            }
            roots = forestRoots(shape, (id) => nodes.has(id))
          }

          return {
            roots,
            nodes: [...nodes.values()]
              .sort(byPath)
              .map((node) => withFlags(node, manageScope, readScope)),
          }
        }),
      )
    }),
  }
}
