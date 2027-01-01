import { Effect } from 'effect'
import type { OrgNodeRef } from '@qualy/org-contract'
import { defaultLocale } from '@qualy/i18n-contract'
import { OrgNodeRefused, OrgProvisioning } from '@qualy/org-contract/effect'
import { render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type { OrgBasics } from './basics.ts'
import {
  childNamed,
  insertRoot,
  insertType,
  listRules,
  listTypes,
  nodesById,
  renameRoot,
  rootNode,
} from './db.ts'
import type { OrgDeps } from './deps.ts'
import type { NodeChanges } from './nodes.ts'
import type * as M from '#messages'

const m = messageRefs<typeof M>(import.meta.url)

// Many units at once, for whoever brings a directory in.

export const makeOrgProvisioning = (
  deps: OrgDeps,
  { purgeUnused }: OrgBasics,
  createNode: NodeChanges['createNode'],
) => {
  const { withDb } = deps

  /**
   * The bulk door a directory import materialises units through: reads of
   * the grammar and the tree, one child created on the caller's own
   * transaction under the authority the single creation asks for, and one
   * leaf taken away when nothing uses it.
   */
  const asRef = (node: {
    id: string
    parentId: string | null
    orgTypeId: string
    name: string
    path: string
    depth: number
  }): OrgNodeRef => ({
    id: node.id,
    parentId: node.parentId,
    orgTypeId: node.orgTypeId,
    name: node.name,
    path: node.path,
    depth: node.depth,
  })

  const provisioning: OrgProvisioning['Service'] = {
    rootNode: (tenantId) =>
      withDb(rootNode(tenantId)).pipe(
        Effect.orDie,
        Effect.map((node) => (node ? asRef(node) : null)),
      ),
    plantRoot: Effect.fn('Org.plantRoot')(function* (tenantId, name) {
      const planted = Effect.gen(function* () {
        const { id } = yield* insertType({
          tenantId,
          name: render(text(m.root_kind), { locale: defaultLocale }),
          sortOrder: 0,
        })
        return yield* insertRoot({ tenantId, orgTypeId: id, name })
      })
      return asRef(yield* withDb(planted).pipe(Effect.orDie))
    }),
    renameRoot: (tenantId, from, to) =>
      withDb(renameRoot(tenantId, from, to)).pipe(Effect.orDie, Effect.asVoid),
    nodesById: (tenantId, ids) =>
      withDb(nodesById(tenantId, ids)).pipe(
        Effect.orDie,
        Effect.map((nodes) => nodes.map(asRef)),
      ),
    childNamed: (tenantId, parentId, name) =>
      withDb(childNamed(tenantId, parentId, name)).pipe(
        Effect.orDie,
        Effect.map((node) => (node ? asRef(node) : null)),
      ),
    types: (tenantId) =>
      withDb(listTypes(tenantId)).pipe(
        Effect.orDie,
        Effect.map((rows) =>
          rows.map((row) => ({ id: row.id, name: row.name, sortOrder: row.sortOrder })),
        ),
      ),
    rules: (tenantId) =>
      withDb(listRules(tenantId)).pipe(
        Effect.orDie,
        Effect.map((rows) =>
          rows.map((row) => ({ parentTypeId: row.parentTypeId, childTypeId: row.childTypeId })),
        ),
      ),
    createChild: (tenantId, input, as) =>
      createNode(tenantId, input, as).pipe(
        Effect.map((node) =>
          asRef({
            id: node.id,
            parentId: node.parentId,
            orgTypeId: node.orgTypeId,
            name: node.name,
            path: node.path,
            depth: node.depth,
          }),
        ),
        Effect.catchTags({
          ORG_NODE_NOT_FOUND: () => new OrgNodeRefused({ reason: 'parent-missing' }),
          ORG_TYPE_NOT_FOUND: () => new OrgNodeRefused({ reason: 'type-missing' }),
          ORG_NODE_RULE_VIOLATION: () => new OrgNodeRefused({ reason: 'rule' }),
          ORG_NODE_CONFLICT: () => new OrgNodeRefused({ reason: 'duplicate' }),
          ORG_NODE_IN_USE: () => new OrgNodeRefused({ reason: 'other' }),
        }),
      ),
    deleteUnused: (tenantId, nodeId, as) =>
      purgeUnused(tenantId, nodeId, as).pipe(
        Effect.map(() => 'deleted' as const),
        Effect.catchTags({
          ORG_NODE_NOT_FOUND: () => Effect.succeed('missing' as const),
          ORG_NODE_HAS_CHILDREN: () => Effect.succeed('has-children' as const),
          ORG_NODE_IN_USE: () => Effect.succeed('in-use' as const),
          ORG_NODE_IS_ROOT: () => Effect.succeed('in-use' as const),
          ORG_NODE_CONFLICT: () => Effect.succeed('in-use' as const),
        }),
      ),
  }

  return {
    provisioning,
  }
}

export type OrgProvisioningParts = ReturnType<typeof makeOrgProvisioning>
