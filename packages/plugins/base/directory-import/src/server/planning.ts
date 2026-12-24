import { Effect } from 'effect'
import type { OrgNodeRef } from '@qualy/org-contract'
import type { AttachmentMeta } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import type { SheetTable } from '@qualy/spreadsheet'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import type { ImportBasics } from './basics.ts'
import type { ImportDeps } from './deps.ts'
import { UserImportMappingInvalid } from './errors.ts'
import { resolveChain } from './mapping.ts'
import {
  type ImportRequest,
  MANAGE,
  MANAGE_TREE,
  PATH_SEPARATOR,
  pathOf,
  type Plan,
  type ResolvedNode,
} from './model.ts'
import { desiredTree, type ImportIssue, type JudgedRow, judgeRows, leafKeyOf } from './plan.ts'
import { nodesReached } from './rows.ts'
import type { ImportSource } from './source.ts'

// What an import would do, worked out the same way before it is confirmed and
// again as it is made.

export const ISSUE_CAP = 100

export const makePlanning = (
  deps: ImportDeps,
  { dieQuery, requireReach, requireManageSomewhere, unreached, ancestryOf, namesOf }: ImportBasics,
  { stagedFile, tableOf }: ImportSource,
) => {
  const { withDb, rbac, org, users } = deps

  /**
   * The whole judgement, from the staged file to a fingerprint: what the
   * grammar makes of the mapping, what each row says, which units exist
   * and which would be made, who is already on the books.
   *
   * The lookups run on whatever connection the caller is on, so the commit
   * runs this inside its transaction and reads the tree it will write into.
   */
  const plan = Effect.fn('DirectoryImport.plan')(function* (
    tenantId: string,
    input: ImportRequest,
    as: Principal,
    prepared?: { readonly meta: AttachmentMeta; readonly table: SheetTable },
  ) {
    if (prepared === undefined) yield* requireManageSomewhere(as)
    const meta = prepared?.meta ?? (yield* stagedFile(tenantId, input.attachmentId, as))
    const table =
      prepared?.table ??
      (yield* tableOf(tenantId, input.attachmentId, as, input.sheet, input.headerRow))

    const [root, types, rules] = yield* Effect.all([
      org.rootNode(tenantId),
      org.types(tenantId),
      org.rules(tenantId),
    ])
    // the anchor and everything above it, root first, off its own path
    const anchorId = input.mapping.organization.anchorNodeId ?? root?.id ?? ''
    const anchorNode = (yield* org.nodesById(tenantId, [anchorId]))[0]
    const ancestry = anchorNode === undefined ? [] : yield* ancestryOf(tenantId, anchorNode)
    const resolved = resolveChain({
      root,
      types,
      rules,
      ancestry,
      mapping: input.mapping,
      headers: new Set(table.headers.map((header) => header.column)),
    })
    if (!resolved.ok) {
      return yield* new UserImportMappingInvalid({
        reason: resolved.problem.reason,
        subject: resolved.problem.subject,
      })
    }
    const chain = resolved.chain

    // who the rows will be, and whether they may stand there at all
    const type = yield* users.userType(tenantId, input.userTypeId)
    if (type === null)
      return yield* new UserImportMappingInvalid({
        reason: 'user-type-missing',
        subject: input.userTypeId,
      })
    if (!type.enabled)
      return yield* new UserImportMappingInvalid({ reason: 'user-type-disabled', subject: type.id })
    if (type.isSystem)
      return yield* new UserImportMappingInvalid({ reason: 'user-type-system', subject: type.id })
    const legal = yield* users.placementAllowedAtType(tenantId, type.id, chain.leafTypeId)
    if (legal !== true) {
      return yield* new UserImportMappingInvalid({ reason: 'placement', subject: chain.leafTypeId })
    }
    // authority over the anchor: every row stands under it
    yield* requireReach(as, MANAGE, chain.anchor.id)

    const rows = judgeRows(table.rows, input.mapping, chain)
    const issues: ImportIssue[] = rows.flatMap((row) => row.issues)
    const anchorPath = (yield* namesOf(tenantId, chain.anchor)).join(PATH_SEPARATOR)

    // the tree, level by level: a unit whose parent is yet to be made is
    // yet to be made itself, and one that exists under another type is a
    // conflict rather than something to reuse
    const desired = desiredTree(rows, chain)
    const nodeByKey = new Map<string, ResolvedNode>()
    for (const wanted of desired) {
      const parent = wanted.parentKey === null ? null : nodeByKey.get(wanted.parentKey)!
      const parentId = wanted.parentKey === null ? chain.anchor.id : parent!.existing?.id
      let existing: OrgNodeRef | null = null
      let conflict = parent?.conflict ?? false
      if (parentId !== undefined && !conflict) {
        existing = yield* org.childNamed(tenantId, parentId, wanted.name)
        if (existing !== null && existing.orgTypeId !== wanted.orgTypeId) {
          conflict = true
          existing = null
        }
      }
      const node: ResolvedNode = {
        key: wanted.key,
        path: pathOf(anchorPath, wanted.names),
        depth: wanted.depth,
        orgTypeId: wanted.orgTypeId,
        name: wanted.name,
        parentKey: wanted.parentKey,
        existing,
        conflict,
      }
      nodeByKey.set(wanted.key, node)
      if (conflict && !(parent?.conflict ?? false)) {
        issues.push({
          rowNo: null,
          field: null,
          severity: 'error',
          reason: 'node-type-conflict',
          detail: node.path,
        })
      }
    }
    const nodes = [...nodeByKey.values()]
    const creating = nodes.filter((node) => node.existing === null && !node.conflict)
    if (creating.length > 0) yield* requireReach(as, MANAGE_TREE, chain.anchor.id)

    // the people: on the books already, or not yet
    const complete = rows.filter((row) => row.issues.length === 0)
    const known = new Map(
      (yield* users.byBusinessNo(
        tenantId,
        complete.map((row) => row.businessNo),
      )).map((one) => [one.businessNo, one] as const),
    )
    // Somebody already on the books is described only to a caller who
    // administers them. To anybody else, saying which of the name, the type
    // or the unit differs from the row would confirm who holds a number the
    // caller cannot see, a spreadsheet of guesses at a time; the number
    // being taken is all the row needs to say.
    const scope = yield* rbac.listAuthorizedScope(as, MANAGE)
    const reached = scope.tenantWide
      ? null
      : yield* dieQuery(
          withDb(
            nodesReached(
              tenantId,
              scope,
              [...known.values()].flatMap((one) =>
                one.primaryOrgNodeId === null ? [] : [one.primaryOrgNodeId],
              ),
            ),
          ),
        )
    const administers = (nodeId: string | null) =>
      reached === null || (nodeId !== null && reached.has(nodeId))
    const people: {
      row: JudgedRow
      disposition: 'create' | 'existing'
      existingId: string | null
      leafKey: string | null
    }[] = []
    for (const row of complete) {
      const leafKey = leafKeyOf(row)
      const leaf = leafKey === null ? null : nodeByKey.get(leafKey)!
      if (leaf?.conflict) {
        issues.push({
          rowNo: row.rowNo,
          field: null,
          severity: 'error',
          reason: 'node-type-conflict',
          detail: leaf.path,
        })
        continue
      }
      const standingAt = leafKey === null ? chain.anchor.id : (leaf!.existing?.id ?? null)
      const found = known.get(row.businessNo)
      if (found === undefined) {
        people.push({ row, disposition: 'create', existingId: null, leafKey })
        continue
      }
      if (!administers(found.primaryOrgNodeId)) {
        issues.push({
          rowNo: row.rowNo,
          field: 'businessNo',
          severity: 'error',
          reason: 'business-no-taken',
        })
        continue
      }
      const differs: string[] = []
      if (found.displayName !== row.displayName) differs.push('displayName')
      if (found.userTypeId !== type.id) differs.push('userType')
      if (standingAt === null || found.primaryOrgNodeId !== standingAt) differs.push('organization')
      if (differs.length > 0) {
        issues.push({
          rowNo: row.rowNo,
          field: 'businessNo',
          severity: 'error',
          reason: 'user-conflict',
          detail: differs.join(','),
        })
        continue
      }
      people.push({ row, disposition: 'existing', existingId: found.id, leafKey })
    }

    // The commit asks each write for its own authority: a unit is created
    // under org.tree.manage at its parent, a person is placed under
    // auth.user.manage where they stand. Authority at the anchor alone says
    // nothing about the units below it when it covers the anchor only, so
    // every unit the commit would touch is asked here and one it could not is
    // named, rather than the whole import failing at the commit. A unit yet
    // to be made is reached only by a grant over the whole subtree of the
    // nearest unit that exists.
    const outOfReach = yield* unreached(tenantId, as, chain.anchor.id, nodeByKey, [
      {
        code: MANAGE_TREE,
        reason: 'unit-out-of-reach',
        // what a creation writes to is the parent
        targets: creating.map((node) => ({
          key: node.parentKey,
          label: node.path,
        })),
      },
      {
        code: MANAGE,
        reason: 'placement-out-of-reach',
        targets: [
          ...new Set(
            people.filter((one) => one.disposition === 'create').map((one) => one.leafKey),
          ),
        ].map((key) => ({
          key,
          label: key === null ? anchorPath : nodeByKey.get(key)!.path,
        })),
      },
    ])
    issues.push(...outOfReach)

    const fingerprint = hashCanonicalJson({
      attachmentId: input.attachmentId,
      contentHash: meta.integrityValue,
      sheet: input.sheet,
      headerRow: input.headerRow,
      userTypeId: input.userTypeId,
      chain: chain.levels.map((level) => [level.orgTypeId, level.node?.id ?? level.column ?? '']),
      anchor: chain.anchor.id,
      creating: creating.map((node) => node.key).sort(),
      reusing: nodes
        .filter((node) => node.existing !== null)
        .map((node) => [node.key, node.existing!.id])
        // the default order, which compares each pair as its text
        .sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)),
      create: people
        .filter((one) => one.disposition === 'create')
        .map((one) => one.row.businessNo)
        .sort(),
      existing: people
        .filter((one) => one.disposition === 'existing')
        .map((one) => one.row.businessNo)
        .sort(),
      errors: issues.length,
    })
    return {
      meta,
      chain,
      table,
      rows,
      nodes,
      nodeByKey,
      people,
      issues,
      fingerprint,
    } satisfies Plan
  })

  const previewOf = (found: Plan) => {
    const creating = found.nodes.filter((node) => node.existing === null && !node.conflict)
    return {
      chain: found.chain.levels.map((level) => ({
        orgTypeId: level.orgTypeId,
        orgTypeName: level.orgTypeName,
        source: level.source,
        detail: level.node?.name ?? level.column ?? '',
      })),
      nodes: {
        reused: found.nodes.filter((node) => node.existing !== null).length,
        created: creating.length,
        conflicts: found.nodes.filter((node) => node.conflict).length,
      },
      users: {
        create: found.people.filter((one) => one.disposition === 'create').length,
        existing: found.people.filter((one) => one.disposition === 'existing').length,
        warnings: found.issues.filter((issue) => issue.severity === 'warning').length,
        errors: found.issues.filter((issue) => issue.severity === 'error').length,
      },
      rowCount: found.rows.length,
      issues: found.issues.slice(0, ISSUE_CAP),
      createdNodes: creating.slice(0, ISSUE_CAP).map((node) => node.path),
      planFingerprint: found.fingerprint,
    }
  }

  return {
    plan,
    previewOf,
  }
}

export type Planning = ReturnType<typeof makePlanning>
