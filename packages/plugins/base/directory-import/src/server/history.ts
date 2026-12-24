import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import type { ImportBasics } from './basics.ts'
import type { ImportDeps } from './deps.ts'
import { MANAGE, PATH_SEPARATOR } from './model.ts'
import {
  eventsOf,
  type ImportRow,
  importsCount,
  importsPage,
  nodesOf,
  nodesReached,
  rowsCount,
  rowsPage,
  standingOf,
} from './rows.ts'

// The imports there were, and what each of them did.

export const makeHistory = (deps: ImportDeps, { dieQuery, namesOf, reachable }: ImportBasics) => {
  const { withDb, rbac, org } = deps

  const summaryOf = Effect.fn('DirectoryImport.summaryOf')(function* (
    tenantId: string,
    row: ImportRow,
  ) {
    const standing = yield* dieQuery(withDb(standingOf(tenantId, row.id)))
    const anchor = (yield* org.nodesById(tenantId, [row.anchorNodeId]))[0]
    const anchorPath =
      anchor === undefined ? '' : (yield* namesOf(tenantId, anchor)).join(PATH_SEPARATOR)
    const types = new Map((yield* org.types(tenantId)).map((type) => [type.id, type.name]))
    const chain = (row.chainSnapshot as readonly { orgTypeId?: string }[]).map(
      (level) => types.get(level.orgTypeId ?? '') ?? '',
    )
    return {
      id: row.id,
      filename: row.filenameSnapshot,
      sizeBytes: String(row.sizeBytes),
      actorId: row.actorId,
      actorName: row.actorName,
      userTypeName: row.userTypeName,
      anchorPath,
      chain,
      sourceRowCount: row.sourceRowCount,
      createdUserCount: row.createdUserCount,
      existingUserCount: row.existingUserCount,
      createdNodeCount: row.createdNodeCount,
      reusedNodeCount: row.reusedNodeCount,
      createdAt: new Date(row.createdAt).toISOString(),
      standing,
    }
  })

  const list = Effect.fn('DirectoryImport.list')(function* (
    tenantId: string,
    page: { readonly page?: string; readonly limit?: string },
    as: Principal,
  ) {
    const scope = yield* rbac.listAuthorizedScope(as, MANAGE)
    const limit = pageSize(page.limit, DEFAULT_PAGE_SIZE)
    const total = yield* dieQuery(withDb(importsCount({ tenantId, scope })))
    const window = pageWindow(pageNumber(page.page), limit, total)
    const found = yield* dieQuery(
      withDb(importsPage({ tenantId, scope, offset: window.offset, limit })),
    )
    const summaries = []
    for (const row of found) summaries.push(yield* summaryOf(tenantId, row))
    return { items: summaries, total, page: window.page, pageSize: limit }
  })

  const detail = Effect.fn('DirectoryImport.detail')(function* (
    tenantId: string,
    importId: string,
    as: Principal,
  ) {
    const row = yield* reachable(tenantId, importId, as)
    const scope = yield* rbac.listAuthorizedScope(as, MANAGE)
    const [summary, events, nodes, visibleRows, allRows] = yield* Effect.all([
      summaryOf(tenantId, row),
      dieQuery(withDb(eventsOf(tenantId, importId))),
      dieQuery(withDb(nodesOf(tenantId, importId))),
      dieQuery(withDb(rowsCount({ tenantId, importId, scope }))),
      dieQuery(withDb(rowsCount({ tenantId, importId, scope: { tenantWide: true, anchors: [] } }))),
    ])
    // The units, like the rows, only where the reader's authority reaches:
    // the record that an import happened is the anchor's, the units under it
    // are each their own. A unit since purged is reached by nobody below the
    // tenant, as the rows' own reading has it. What is left out is counted,
    // so a screen can say there is more than it shows.
    const reached = yield* dieQuery(
      withDb(
        nodesReached(
          tenantId,
          scope,
          nodes.flatMap((node) =>
            node.presentId === null || node.orgNodeId === null ? [] : [node.orgNodeId],
          ),
        ),
      ),
    )
    const shown = nodes.filter((node) =>
      node.presentId === null || node.orgNodeId === null
        ? scope.tenantWide
        : reached.has(node.orgNodeId),
    )
    return {
      hidden: { rows: allRows - visibleRows, nodes: nodes.length - shown.length },
      import: summary,
      events: events.map((event) => ({
        id: event.id,
        kind: event.kind as 'reversed' | 'nodes-cleaned',
        actorId: event.actorId,
        actorName: event.actorName,
        reason: event.reason,
        affectedUserCount: event.affectedUserCount,
        deletedNodeCount: event.deletedNodeCount,
        retainedNodeCount: event.retainedNodeCount,
        createdAt: new Date(event.createdAt).toISOString(),
      })),
      nodes: shown.map((node) => ({
        id: node.id,
        orgNodeId: node.orgNodeId,
        path: node.pathSnapshot,
        depth: node.depthInImport,
        disposition: node.disposition as 'created' | 'reused',
        present: node.presentId !== null,
      })),
    }
  })

  const rows = Effect.fn('DirectoryImport.rows')(function* (
    tenantId: string,
    importId: string,
    page: { readonly page?: string; readonly limit?: string },
    as: Principal,
  ) {
    yield* reachable(tenantId, importId, as)
    // Seeing that an import happened is the anchor's; reading who is in it
    // is each row's own. A reader whose authority stops at the anchor
    // itself reaches none of the people it placed in the units below, and
    // reads only the rows placed where their authority reaches.
    const scope = yield* rbac.listAuthorizedScope(as, MANAGE)
    const limit = pageSize(page.limit, DEFAULT_PAGE_SIZE)
    const total = yield* dieQuery(withDb(rowsCount({ tenantId, importId, scope })))
    const window = pageWindow(pageNumber(page.page), limit, total)
    const items = yield* dieQuery(
      withDb(rowsPage({ tenantId, importId, scope, offset: window.offset, limit })),
    )
    return {
      total,
      page: window.page,
      pageSize: limit,
      items: items.map((row) => ({
        sourceRowNo: row.sourceRowNo,
        userId: row.userId,
        businessNo: row.businessNoSnapshot,
        displayName: row.displayNameSnapshot,
        orgPath: row.primaryOrgPathSnapshot,
        disposition: row.disposition as 'created' | 'existing',
        // eslint-disable-next-line typescript/no-unnecessary-type-assertion -- keeps the literals from widening to string
        standing: (row.userId === null || row.presentId === null
          ? 'missing'
          : row.deletedAt !== null
            ? 'deleted'
            : row.enabled
              ? 'active'
              : 'disabled') as 'active' | 'disabled' | 'deleted' | 'missing',
      })),
    }
  })

  return {
    list,

    detail,

    rows,
  }
}
