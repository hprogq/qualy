import { Effect } from 'effect'
import type { NodeUsage, NodeUsageReport } from '@qualy/org-contract/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { byPath, coveredBy, forestRoots, forestShape, subtreeCoveredBy } from '../coverage.ts'
import type { OrgBasics } from './basics.ts'
import { countChildren, oneNode, rootNode, subtree } from './db.ts'
import { NodeNotFound } from './errors.ts'
import type { NodeRow, NodeView } from './model.ts'

// The tree, as far as somebody may read it.

export interface Forest {
  readonly readNode: (
    tenantId: string,
    nodeId: string,
    as: Principal,
  ) => Effect.Effect<NodeView, NodeNotFound | AccessDenied>
  readonly childCount: (tenantId: string, nodeId: string) => Effect.Effect<number>
  /** what stands on a unit, for whoever may take it out of the structure */
  readonly nodeUsage: (
    tenantId: string,
    nodeId: string,
    as: Principal,
    usageOf: NodeUsageReport,
  ) => Effect.Effect<
    { isRoot: boolean; children: number; usage: readonly NodeUsage[] },
    NodeNotFound | AccessDenied
  >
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

    /** the true number of units directly under one, for whoever may read it */
    childCount: Effect.fn('Org.childCount')(function* (tenantId: string, nodeId: string) {
      return yield* readInSnapshot(() => countChildren(tenantId, nodeId).pipe(Effect.orDie))
    }),

    nodeUsage: Effect.fn('Org.nodeUsage')(function* (
      tenantId: string,
      nodeId: string,
      as: Principal,
      usageOf: NodeUsageReport,
    ) {
      // the unit is read as any other, so one the caller cannot see answers
      // as a missing one
      const node = yield* readNode(tenantId, nodeId, as)
      // What stands on a unit names people and who holds which duty there:
      // it is the delete's checklist, so it is the delete's authority that
      // opens it. Reading the tree does not reach those names anywhere else.
      if (!node.manageable) {
        return yield* new AccessDenied({ reason: 'not allowed to manage this unit' })
      }
      return {
        isRoot: node.parentId === null,
        children: yield* readInSnapshot(() => countChildren(tenantId, node.id).pipe(Effect.orDie)),
        usage: yield* usageOf(tenantId, node.id),
      }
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
