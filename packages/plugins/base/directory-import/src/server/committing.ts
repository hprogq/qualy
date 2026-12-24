import { Effect } from 'effect'
import type { OrgNodeRef } from '@qualy/org-contract'
import { transaction } from '@qualy/plugin-database/server'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { ImportCommitted } from '../actions.ts'
import type { ImportBasics } from './basics.ts'
import { lockTenant } from './db.ts'
import type { ImportDeps } from './deps.ts'
import {
  importConstraints,
  UserImportInvalid,
  UserImportPlanChanged,
  UserImportSourceUnavailable,
} from './errors.ts'
import type { ImportRequest, ResolvedNode } from './model.ts'
import { ISSUE_CAP, type Planning } from './planning.ts'
import type { ImportSource } from './source.ts'
import { insertImport, insertNodes, insertRows } from './writes.ts'

// Making an import: the whole of it, or nothing.

export const makeCommitting = (
  deps: ImportDeps,
  { requireManageSomewhere }: ImportBasics,
  { stagedFile, tableOf }: ImportSource,
  { plan }: Planning,
) => {
  const { withDb, audit, storage, org, users } = deps

  const commit = Effect.fn('DirectoryImport.commit')(function* (
    tenantId: string,
    input: ImportRequest & { readonly expectedPlanFingerprint: string },
    as: Principal,
  ) {
    // the file is read outside the lock: nothing about a workbook needs the
    // tenant serialized behind it
    yield* requireManageSomewhere(as)
    const meta = yield* stagedFile(tenantId, input.attachmentId, as)
    const table = yield* tableOf(tenantId, input.attachmentId, as, input.sheet, input.headerRow)
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId).pipe(Effect.orDie)
          const found = yield* plan(tenantId, input, as, { meta, table })
          if (found.issues.some((issue) => issue.severity === 'error')) {
            return yield* new UserImportInvalid({ issues: found.issues.slice(0, ISSUE_CAP) })
          }
          // what the reader confirmed has to be what is here now
          if (found.fingerprint !== input.expectedPlanFingerprint) {
            return yield* new UserImportPlanChanged()
          }

          // units first, parents before children, each under the authority
          // the single creation asks for
          const createdIds = new Map<string, OrgNodeRef>()
          const idOf = (node: ResolvedNode): string =>
            node.existing?.id ?? createdIds.get(node.key)!.id
          for (const node of found.nodes) {
            if (node.existing !== null) continue
            const parentId =
              node.parentKey === null
                ? found.chain.anchor.id
                : idOf(found.nodeByKey.get(node.parentKey)!)
            const made = yield* org
              .createChild(tenantId, { parentId, orgTypeId: node.orgTypeId, name: node.name }, as)
              .pipe(Effect.catchTag('OrgNodeRefused', () => new UserImportPlanChanged()))
            createdIds.set(node.key, made)
          }

          // then the people, in one judged batch
          const toCreate = found.people.filter((one) => one.disposition === 'create')
          const created = yield* users
            .createUsers(
              tenantId,
              toCreate.map((one) => ({
                displayName: one.row.displayName,
                businessNo: one.row.businessNo,
                userTypeId: input.userTypeId,
                primaryOrgNodeId:
                  one.leafKey === null
                    ? found.chain.anchor.id
                    : idOf(found.nodeByKey.get(one.leafKey)!),
              })),
              as,
            )
            .pipe(Effect.catchTag('UserProvisioningRefused', () => new UserImportPlanChanged()))
          const createdIdByIndex = new Map(created.map((one) => [one.index, one.id]))

          // the file enters history in the same transaction the people do
          yield* storage
            .bind({ tenantId, attachmentId: input.attachmentId, ownerUserId: as.userId })
            .pipe(Effect.catch(() => Effect.fail(new UserImportSourceUnavailable())))

          const importId = yield* insertImport({
            tenantId,
            sourceAttachmentId: input.attachmentId,
            filenameSnapshot: meta.filename,
            sizeBytes: meta.size.toString(),
            contentHashAlgorithm: meta.integrityAlgorithm,
            contentHash: meta.integrityValue,
            actorId: as.userId,
            sheetName: input.sheet,
            headerRow: input.headerRow,
            userTypeId: input.userTypeId,
            anchorNodeId: found.chain.anchor.id,
            mappingSnapshot: input.mapping,
            chainSnapshot: found.chain.levels.map((level) => ({
              orgTypeId: level.orgTypeId,
              source: level.source,
              detail: level.node?.id ?? level.column ?? '',
            })),
            sourceRowCount: found.rows.length,
            createdUserCount: created.length,
            existingUserCount: found.people.length - toCreate.length,
            createdNodeCount: createdIds.size,
            reusedNodeCount: found.nodes.length - createdIds.size,
          }).pipe(translateConstraints(importConstraints))
          yield* insertRows(
            tenantId,
            importId,
            found.people.map((one, at) => {
              const leaf = one.leafKey === null ? null : found.nodeByKey.get(one.leafKey)!
              const index = toCreate.indexOf(one)
              return {
                sourceRowNo: one.row.rowNo,
                userId:
                  one.disposition === 'create'
                    ? (createdIdByIndex.get(index) ?? null)
                    : one.existingId,
                businessNoSnapshot: one.row.businessNo,
                displayNameSnapshot: one.row.displayName,
                primaryOrgNodeIdSnapshot: leaf === null ? found.chain.anchor.id : idOf(leaf),
                primaryOrgPathSnapshot: leaf === null ? found.chain.anchor.name : leaf.path,
                disposition: one.disposition === 'create' ? 'created' : 'existing',
                at,
              }
            }),
          )
          yield* insertNodes(
            tenantId,
            importId,
            found.nodes.map((node) => ({
              orgNodeId: idOf(node),
              parentNodeIdSnapshot:
                node.parentKey === null
                  ? found.chain.anchor.id
                  : idOf(found.nodeByKey.get(node.parentKey)!),
              orgTypeIdSnapshot: node.orgTypeId,
              nameSnapshot: node.name,
              pathSnapshot: node.path,
              depthInImport: node.depth,
              disposition: node.existing === null ? 'created' : 'reused',
            })),
          )
          yield* audit.record(ImportCommitted, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id: importId, label: meta.filename },
            organizationId: found.chain.anchor.id,
            details: {
              userTypeId: input.userTypeId,
              anchorNodeId: found.chain.anchor.id,
              createdUsers: created.length,
              existingUsers: found.people.length - toCreate.length,
              createdNodes: createdIds.size,
              reusedNodes: found.nodes.length - createdIds.size,
            },
          })
          return {
            importId,
            createdUsers: created.length,
            existingUsers: found.people.length - toCreate.length,
            createdNodes: createdIds.size,
            reusedNodes: found.nodes.length - createdIds.size,
          }
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  })

  return {
    commit,
  }
}
