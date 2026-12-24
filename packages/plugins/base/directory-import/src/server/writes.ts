import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from './db.ts'

// Writing an import down: itself, its rows, its units, and what was done with it.

const jsonb = (value: unknown) => sql<Record<string, unknown>>`${JSON.stringify(value)}::jsonb`

export const insertImport = (input: {
  tenantId: string
  sourceAttachmentId: string
  filenameSnapshot: string
  sizeBytes: string
  contentHashAlgorithm: string | null
  contentHash: string | null
  actorId: string
  sheetName: string
  headerRow: number
  userTypeId: string
  anchorNodeId: string
  mappingSnapshot: unknown
  chainSnapshot: unknown
  sourceRowCount: number
  createdUserCount: number
  existingUserCount: number
  createdNodeCount: number
  reusedNodeCount: number
}) =>
  db.query((k) =>
    k
      .insertInto('DirectoryImport')
      .values({
        tenantId: input.tenantId,
        sourceAttachmentId: input.sourceAttachmentId,
        filenameSnapshot: input.filenameSnapshot,
        sizeBytes: sql<string>`${input.sizeBytes}::bigint` as never,
        contentHashAlgorithm: input.contentHashAlgorithm,
        contentHash: input.contentHash,
        actorId: input.actorId,
        sheetName: input.sheetName,
        headerRow: input.headerRow,
        userTypeId: input.userTypeId,
        anchorNodeId: input.anchorNodeId,
        mappingSnapshot: jsonb(input.mappingSnapshot),
        chainSnapshot: jsonb(input.chainSnapshot) as never,
        sourceRowCount: input.sourceRowCount,
        createdUserCount: input.createdUserCount,
        existingUserCount: input.existingUserCount,
        createdNodeCount: input.createdNodeCount,
        reusedNodeCount: input.reusedNodeCount,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
      .then((row) => row.id),
  )

export const insertRows = (
  tenantId: string,
  importId: string,
  rows: readonly {
    sourceRowNo: number
    userId: string | null
    businessNoSnapshot: string
    displayNameSnapshot: string
    primaryOrgNodeIdSnapshot: string
    primaryOrgPathSnapshot: string
    disposition: string
    at: number
  }[],
) =>
  rows.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .insertInto('DirectoryImportRow')
          .values(
            rows.map((row) => ({
              tenantId,
              importId,
              sourceRowNo: row.sourceRowNo,
              userId: row.userId,
              businessNoSnapshot: row.businessNoSnapshot,
              displayNameSnapshot: row.displayNameSnapshot,
              primaryOrgNodeIdSnapshot: row.primaryOrgNodeIdSnapshot,
              primaryOrgPathSnapshot: row.primaryOrgPathSnapshot,
              disposition: row.disposition,
            })),
          )
          .execute(),
      )

export const insertNodes = (
  tenantId: string,
  importId: string,
  nodes: readonly {
    orgNodeId: string
    parentNodeIdSnapshot: string
    orgTypeIdSnapshot: string
    nameSnapshot: string
    pathSnapshot: string
    depthInImport: number
    disposition: string
  }[],
) =>
  nodes.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .insertInto('DirectoryImportNode')
          .values(nodes.map((node) => ({ tenantId, importId, ...node })))
          .execute(),
      )

export const insertEvent = (input: {
  tenantId: string
  importId: string
  kind: string
  actorId: string
  reason: string | null
  affectedUserCount: number
  deletedNodeCount: number
  retainedNodeCount: number
}) => db.query((k) => k.insertInto('DirectoryImportEvent').values(input).execute())
