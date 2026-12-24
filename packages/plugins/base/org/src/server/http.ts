import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { Api } from '@qualy/api-kit/plugin'
import { NodeUsageCatalog } from '@qualy/org-contract/plugin'
import { render } from '@qualy/text'
import { orgApiGroup } from '../api.ts'
import { Org } from './index.ts'
import type { NodeView, RuleRow, TypeRow } from './model.ts'
import { CurrentUser } from './session-port.ts'

// What the organization service answers over http.

// Rows leave the database in snake_case; the contract describes camelCase.
const toTypeDto = (row: TypeRow) => ({
  id: row.id,
  name: row.name,
  sortOrder: row.sortOrder,
})

const toNodeDto = (node: NodeView) => ({
  id: node.id,
  parentId: node.parentId,
  orgTypeId: node.orgTypeId,
  name: node.name,
  depth: node.depth,
  sortOrder: node.sortOrder,
  manageable: node.manageable,
  subtreeManageable: node.subtreeManageable,
  subtreeVisible: node.subtreeVisible,
})

const toRuleDto = (row: RuleRow) => ({
  parentTypeId: row.parentTypeId,
  childTypeId: row.childTypeId,
})

const local = Api.local(orgApiGroup)

export const orgApiHandlers = HttpApiBuilder.group(local, 'org', (handlers) =>
  handlers
    .handle(
      'changeNodeType',
      Effect.fn('org.changeNodeType.handler')(function* ({ params, payload }) {
        const org = yield* Org
        // the tenant comes from the session, never from the request: a caller
        // must not be able to name the tenant they are acting on
        const principal = yield* CurrentUser
        // the row it produced, as the contract declares: answering ok makes a
        // client re-read to learn what it just wrote
        const node = yield* org.changeNodeType(
          principal.tenantId,
          params.nodeId,
          payload.orgTypeId,
          principal,
        )
        return { node: toNodeDto(node) }
      }),
    )
    .handle(
      'updateNode',
      Effect.fn('org.updateNode.handler')(function* ({ params, payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const node = yield* org.updateNode(principal.tenantId, params.nodeId, payload, principal)
        return { node: toNodeDto(node) }
      }),
    )
    .handle(
      'getNodeUsage',
      Effect.fn('org.getNodeUsage.handler')(function* ({ params }) {
        const org = yield* Org
        const catalog = yield* NodeUsageCatalog
        const principal = yield* CurrentUser
        const { isRoot, children, usage } = yield* org.nodeUsage(
          principal.tenantId,
          params.nodeId,
          principal,
          catalog.usageOf,
        )
        const locale = yield* requestLocale
        return {
          isRoot,
          children,
          usage: usage.map((one) => ({
            kind: one.kind,
            label: render(one.label, { locale }),
            count: one.count,
            clearable: one.clearable,
            examples: [...one.examples],
            target:
              one.target === undefined
                ? null
                : {
                    pageId: one.target.pageId,
                    params: { ...one.target.params },
                    search: { ...one.target.search },
                  },
          })),
        }
      }),
    )
    .handle(
      'deleteNode',
      Effect.fn('org.deleteNode.handler')(function* ({ params }) {
        const org = yield* Org
        const catalog = yield* NodeUsageCatalog
        const principal = yield* CurrentUser
        // The row stays, so no foreign key speaks up any more: what still
        // stands on the unit - people, grants in force, a round under way -
        // is asked of the plugins that own it. What merely remembers the unit
        // (a closed round, a grant withdrawn) is why the row stays, and holds
        // nothing.
        yield* org.deleteNode(
          principal.tenantId,
          params.nodeId,
          principal,
          Effect.map(catalog.usageOf(principal.tenantId, params.nodeId), (usage) =>
            usage.some((one) => one.clearable && one.count > 0),
          ),
        )
        return { ok: true as const }
      }),
    )
    .handle(
      'listDeletedNodes',
      Effect.fn('org.listDeletedNodes.handler')(function* () {
        const org = yield* Org
        const principal = yield* CurrentUser
        const nodes = yield* org.listDeletedNodes(principal.tenantId, principal)
        return {
          nodes: nodes.map((node) => ({ ...node, deletedAt: node.deletedAt.toISOString() })),
        }
      }),
    )
    .handle(
      'restoreNode',
      Effect.fn('org.restoreNode.handler')(function* ({ params }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        yield* org.restoreNode(principal.tenantId, params.nodeId, principal)
        return { ok: true as const }
      }),
    )
    .handle(
      'createNode',
      Effect.fn('org.createNode.handler')(function* ({ payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const node = yield* org.createNode(principal.tenantId, payload, principal)
        return { node: toNodeDto(node) }
      }),
    )
    .handle(
      'setNodePlacement',
      Effect.fn('org.setNodePlacement.handler')(function* ({ params, payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const node = yield* org.moveNode(
          principal.tenantId,
          params.nodeId,
          payload.parentId,
          principal,
          payload.sortOrder,
        )
        return { node: toNodeDto(node) }
      }),
    )
    .handle(
      'getTree',
      Effect.fn('org.getTree.handler')(function* ({ query }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const forest = yield* org.readForest(principal.tenantId, query.nodeId, principal)
        return { roots: forest.roots, nodes: forest.nodes.map(toNodeDto) }
      }),
    )
    .handle(
      'getNode',
      Effect.fn('org.getNode.handler')(function* ({ params }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        return {
          node: toNodeDto(yield* org.readNode(principal.tenantId, params.nodeId, principal)),
        }
      }),
    )
    .handle(
      'listTypes',
      Effect.fn('org.listTypes.handler')(function* () {
        const org = yield* Org
        const principal = yield* CurrentUser
        const types = yield* org.listTypes(principal.tenantId, principal)
        return { types: types.map(toTypeDto) }
      }),
    )
    .handle(
      'createType',
      Effect.fn('org.createType.handler')(function* ({ payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        return { type: toTypeDto(yield* org.createType(principal.tenantId, payload, principal)) }
      }),
    )
    .handle(
      'updateType',
      Effect.fn('org.updateType.handler')(function* ({ params, payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const type = yield* org.updateType(principal.tenantId, params.typeId, payload, principal)
        return { type: toTypeDto(type) }
      }),
    )
    .handle(
      'deleteType',
      Effect.fn('org.deleteType.handler')(function* ({ params }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        yield* org.deleteType(principal.tenantId, params.typeId, principal)
        return { ok: true as const }
      }),
    )
    .handle(
      'listRules',
      Effect.fn('org.listRules.handler')(function* () {
        const org = yield* Org
        const principal = yield* CurrentUser
        const rules = yield* org.listRules(principal.tenantId, principal)
        return { rules: rules.map(toRuleDto) }
      }),
    )
    .handle(
      'putRule',
      Effect.fn('org.putRule.handler')(function* ({ params }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        yield* org.putRule(principal.tenantId, params.parentTypeId, params.childTypeId, principal)
        return { ok: true as const }
      }),
    )
    .handle(
      'deleteRule',
      Effect.fn('org.deleteRule.handler')(function* ({ params }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        yield* org.deleteRule(
          principal.tenantId,
          params.parentTypeId,
          params.childTypeId,
          principal,
        )
        return { ok: true as const }
      }),
    ),
)
