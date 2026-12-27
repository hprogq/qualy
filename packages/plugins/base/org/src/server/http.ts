import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { Api } from '@qualy/api-kit/plugin'
import { pageNumber, pageSize } from '@qualy/api-kit/schema'
import { NodeUsageCatalog, TypeUsageCatalog, UnitMoveCatalog } from '@qualy/org-contract/plugin'
import { withDatabase } from '@qualy/plugin-database/server'
import { render } from '@qualy/text'
import { orgApiGroup } from '../api.ts'
import { exportStructure } from './exporting.ts'
import { Org } from './index.ts'
import type { NodeView, RuleRow, TypeRow } from './model.ts'
import { CurrentUser } from './session-port.ts'

// What the organization service answers over http.

// Rows leave the database in snake_case; the contract describes camelCase.
const toTypeDto = (row: TypeRow) => ({
  id: row.id,
  name: row.name,
  sortOrder: row.sortOrder,
  createdAt: new Date(row.createdAt).toISOString(),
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

/** a page another plugin says something is set at, or nothing */
const toTarget = (
  target:
    | {
        readonly pageId: string
        readonly params?: Readonly<Record<string, string>>
        readonly search?: Readonly<Record<string, string>>
      }
    | undefined,
) =>
  target === undefined
    ? null
    : { pageId: target.pageId, params: { ...target.params }, search: { ...target.search } }

const local = Api.local(orgApiGroup)

export const orgApiHandlers = HttpApiBuilder.group(local, 'org', (handlers) =>
  handlers
    .handle(
      'setNodeTypes',
      Effect.fn('org.setNodeTypes.handler')(function* ({ payload }) {
        const org = yield* Org
        // the tenant comes from the session, never from the request: a caller
        // must not be able to name the tenant they are acting on
        const principal = yield* CurrentUser
        // the rows it produced, as the contract declares: answering ok makes a
        // client re-read to learn what it just wrote
        const nodes = yield* org.changeNodeTypes(
          principal.tenantId,
          payload.nodeIds,
          payload.orgTypeId,
          principal,
        )
        return { nodes: nodes.map(toNodeDto) }
      }),
    )
    .handle(
      'renameNode',
      Effect.fn('org.renameNode.handler')(function* ({ params, payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const node = yield* org.renameNode(
          principal.tenantId,
          params.nodeId,
          payload.name,
          principal,
        )
        return { node: toNodeDto(node) }
      }),
    )
    .handle(
      'orderChildren',
      Effect.fn('org.orderChildren.handler')(function* ({ params, payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        yield* org.orderChildren(principal.tenantId, params.nodeId, payload.childIds, principal)
        return { ok: true as const }
      }),
    )
    .handle(
      'checkDeletion',
      Effect.fn('org.checkDeletion.handler')(function* ({ payload }) {
        const org = yield* Org
        const catalog = yield* NodeUsageCatalog
        const principal = yield* CurrentUser
        const units = yield* org.nodesUsage(
          principal.tenantId,
          payload.nodeIds,
          principal,
          catalog.usageOf,
        )
        const locale = yield* requestLocale
        return {
          units: units.map((unit) => ({
            id: unit.id,
            name: unit.name,
            isRoot: unit.isRoot,
            children: unit.children,
            usage: unit.usage.map((one) => ({
              kind: one.kind,
              label: render(one.label, { locale }),
              count: one.count,
              clearable: one.clearable,
              examples: [...one.examples],
              target: toTarget(one.target),
            })),
          })),
        }
      }),
    )
    .handle(
      'deleteNodes',
      Effect.fn('org.deleteNodes.handler')(function* ({ payload }) {
        const org = yield* Org
        const catalog = yield* NodeUsageCatalog
        const principal = yield* CurrentUser
        // The row stays, so no foreign key speaks up any more: what still
        // stands on the unit - people, grants in force, a round under way -
        // is asked of the plugins that own it. What merely remembers the unit
        // (a closed round, a grant withdrawn) is why the row stays, and holds
        // nothing.
        yield* org.deleteNodes(principal.tenantId, payload.nodeIds, principal, (nodeId) =>
          Effect.map(catalog.usageOf(principal.tenantId, nodeId), (usage) =>
            usage.some((one) => one.clearable && one.count > 0),
          ),
        )
        return { ok: true as const }
      }),
    )
    .handle(
      'listDeletedNodes',
      Effect.fn('org.listDeletedNodes.handler')(function* ({ query }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const limit = pageSize(query.limit, 50)
        const { items, total, page } = yield* org.listDeletedNodes(principal.tenantId, principal, {
          page: pageNumber(query.page),
          limit,
        })
        return {
          items: items.map((node) => ({
            ...node,
            above: [...node.above],
            deletedAt: node.deletedAt.toISOString(),
          })),
          total,
          page,
          pageSize: limit,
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
      'createNodes',
      Effect.fn('org.createNodes.handler')(function* ({ payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const nodes = yield* org.createNodes(principal.tenantId, payload, principal)
        return { nodes: nodes.map(toNodeDto) }
      }),
    )
    .handle(
      'copyNodes',
      Effect.fn('org.copyNodes.handler')(function* ({ payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const nodes = yield* org.copyNodes(principal.tenantId, payload, principal)
        return { nodes: nodes.map(toNodeDto) }
      }),
    )
    .handle(
      'setNodePlacements',
      Effect.fn('org.setNodePlacements.handler')(function* ({ payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        const nodes = yield* org.moveNodes(
          principal.tenantId,
          payload.nodeIds,
          payload.parentId,
          principal,
        )
        return { nodes: nodes.map(toNodeDto) }
      }),
    )
    .handle(
      'previewMove',
      Effect.fn('org.previewMove.handler')(function* ({ payload }) {
        const org = yield* Org
        const catalog = yield* UnitMoveCatalog
        const principal = yield* CurrentUser
        // who holds what at either end is for whoever may make the move
        yield* org.mayMove(principal.tenantId, payload.nodeIds, payload.parentId, principal)
        const effects = yield* catalog.effectsOf(principal.tenantId, {
          nodeIds: payload.nodeIds,
          toParentId: payload.parentId,
        })
        const locale = yield* requestLocale
        return {
          effects: effects.map((one) => ({
            kind: one.kind,
            label: render(one.label, { locale }),
            lines: one.lines.map(({ said, names }) => ({
              said: render(said, { locale }),
              names: names.map((name) => render(name, { locale })),
            })),
          })),
        }
      }),
    )
    .handle(
      'exportStructure',
      Effect.fn('org.exportStructure.handler')(function* ({ payload }) {
        const org = yield* Org
        const withDb = yield* withDatabase
        const principal = yield* CurrentUser
        const locale = yield* requestLocale
        const bytes = yield* withDb(exportStructure(org, principal, payload.nodeId, locale))
        return HttpServerResponse.uint8Array(bytes, {
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
        })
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
        const card = yield* org.readNodeCard(principal.tenantId, params.nodeId, principal)
        return { node: toNodeDto(card.node), createdAt: card.createdAt.toISOString() }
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
      'changeRules',
      Effect.fn('org.changeRules.handler')(function* ({ payload }) {
        const org = yield* Org
        const principal = yield* CurrentUser
        yield* org.changeRules(principal.tenantId, payload, principal)
        return { ok: true as const }
      }),
    )
    .handle(
      'getTypeUsage',
      Effect.fn('org.getTypeUsage.handler')(function* ({ params }) {
        const org = yield* Org
        const catalog = yield* TypeUsageCatalog
        const principal = yield* CurrentUser
        const { units, usage } = yield* org.typeUsage(
          principal.tenantId,
          params.typeId,
          principal,
          catalog.usageOf,
        )
        const locale = yield* requestLocale
        return {
          units,
          usage: usage.map((one) => ({
            kind: one.kind,
            label: render(one.label, { locale }),
            held: one.held,
            blocking: render(one.blocking, { locale }),
            items: one.items === null ? null : [...one.items],
            target: toTarget(one.target),
          })),
        }
      }),
    ),
)
