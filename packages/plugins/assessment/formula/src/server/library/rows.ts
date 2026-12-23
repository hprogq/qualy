import { isoInstant } from '../instant.ts'

// The rows of the library as its queries bring them back, and what a screen
// is told of each.

export interface FormulaTestInput {
  readonly name: string
  readonly input: unknown
  readonly expected: string
}

export interface FunctionRow {
  id: string
  /** the exact published version this draft was forked from, if it was */
  copiedFromVersionId: string | null
  /** the author: who wrote it, and the only person who may edit it */
  createdBy: string
  name: string
  description: string | null
  draftSourceTs: string
  draftTests: readonly FormulaTestInput[]
  draftRevision: number
  detailsRevision: number
  archivedAt: Date | null
  updatedAt: Date
  latestVersionNo: number | null
  latestReleaseName: string | null
}

export interface VersionRow {
  id: string
  versionNo: number
  releaseName: string | null
  releaseNotes: string | null
  publishedByName: string | null
  valueSchemaProfileVersion: number
  regexProfileVersion: number
  sandboxAbiVersion: number
  sourcePolicyVersion: number
  sourcePolicyParserVersion: string
  authoringBuildId: string
  sandboxRuntimeBuildId: string
  sourceTs: string
  runtimeJs: string
  inputSchema: unknown
  outputSchema: unknown
  sourceSha256: string
  runtimeSha256: string
  contractSha256: string
  typescriptVersion: string
  esbuildVersion: string
  formulaAbiVersion: number
  formulaRuntimeSha256: string
  quickjsEngineVersion: string
  tests: readonly FormulaTestInput[]
  testReport: unknown
  publishedBy: string
  publishedAt: Date
  metadataRevision: number
  metadataUpdatedAt: Date | null
  metadataUpdatedBy: string | null
  metadataUpdatedByName?: string | null
  /** only where the query asked for it: how many units it is offered to */
  sharedCount?: number
}

/** how a saved state of the draft came to be */
export type RevisionOrigin =
  | 'created'
  | 'saved'
  | 'restored-from-version'
  | 'restored-from-draft'
  | 'copied-from-template'
  | 'migration'

export interface RevisionRow {
  revisionNo: number
  origin: RevisionOrigin
  sourceSha256: string
  savedBy: string
  savedByName: string | null
  savedAt: Date
  sourceVersionNo: number | null
  sourceReleaseName: string | null
  sourceDraftRevisionNo: number | null
  candidateRef: string | null
  candidateEdited: boolean | null
}

/** where a restore reads the state it puts back */
export type RestoreSource =
  | { readonly kind: 'published-version'; readonly versionNo: number }
  | { readonly kind: 'draft-revision'; readonly revisionNo: number }

/**
 * JSON with its object keys in one order, for telling whether two example
 * lists say the same thing. jsonb gives keys back in an order of its own, so
 * a stored list and the same list sent again differ byte for byte and agree
 * in meaning.
 */
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : held,
  )

export const functionDto = (row: FunctionRow) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  authorUserId: row.createdBy,
  // eslint-disable-next-line typescript/no-unnecessary-type-assertion -- keeps the literals from widening to string
  status: (row.archivedAt === null ? 'active' : 'archived') as 'active' | 'archived',
  draftRevision: row.draftRevision,
  detailsRevision: Number(row.detailsRevision ?? 1),
  latestVersionNo: row.latestVersionNo === null ? null : Number(row.latestVersionNo),
  latestReleaseName: row.latestReleaseName ?? null,
  updatedAt: isoInstant(row.updatedAt),
})

export const functionDetailDto = (row: FunctionRow) => ({
  ...functionDto(row),
  draftSourceTs: row.draftSourceTs,
  draftTests: row.draftTests,
})

export const versionViewDto = (row: VersionRow) => ({
  versionId: row.id,
  versionNo: Number(row.versionNo),
  releaseName: row.releaseName ?? null,
  releaseNotes: row.releaseNotes ?? null,
  contractSha256: row.contractSha256,
  runtimeSha256: row.runtimeSha256,
  publishedBy: row.publishedBy,
  publishedByName: row.publishedByName ?? null,
  publishedAt: isoInstant(row.publishedAt),
  metadataRevision: Number(row.metadataRevision ?? 1),
  ...(row.sharedCount === undefined ? {} : { sharedCount: Number(row.sharedCount) }),
})

export const versionDetailDto = (row: VersionRow) => ({
  ...versionViewDto(row),
  sourceTs: row.sourceTs,
  sourceSha256: row.sourceSha256,
  inputSchema: row.inputSchema,
  outputSchema: row.outputSchema,
  typescriptVersion: row.typescriptVersion,
  esbuildVersion: row.esbuildVersion,
  formulaAbiVersion: row.formulaAbiVersion,
  formulaRuntimeSha256: row.formulaRuntimeSha256,
  quickjsEngineVersion: row.quickjsEngineVersion,
  valueSchemaProfileVersion: Number(row.valueSchemaProfileVersion),
  regexProfileVersion: Number(row.regexProfileVersion),
  sandboxAbiVersion: Number(row.sandboxAbiVersion),
  sourcePolicyVersion: Number(row.sourcePolicyVersion),
  sourcePolicyParserVersion: row.sourcePolicyParserVersion,
  authoringBuildId: row.authoringBuildId,
  sandboxRuntimeBuildId: row.sandboxRuntimeBuildId,
  tests: row.tests,
  testReport: row.testReport,
  metadataUpdatedAt: row.metadataUpdatedAt === null ? null : isoInstant(row.metadataUpdatedAt),
  metadataUpdatedBy: row.metadataUpdatedBy ?? null,
  metadataUpdatedByName: row.metadataUpdatedByName ?? null,
})

export const revisionViewDto = (row: RevisionRow) => ({
  revisionNo: Number(row.revisionNo),
  origin: row.origin,
  sourceSha256: row.sourceSha256,
  savedBy: row.savedBy,
  savedByName: row.savedByName ?? null,
  savedAt: isoInstant(row.savedAt),
  sourceVersion:
    row.sourceVersionNo === null
      ? null
      : { versionNo: Number(row.sourceVersionNo), releaseName: row.sourceReleaseName ?? null },
  sourceDraftRevisionNo:
    row.sourceDraftRevisionNo === null ? null : Number(row.sourceDraftRevisionNo),
  candidate:
    row.candidateRef === null
      ? null
      : { ref: row.candidateRef, edited: row.candidateEdited === true },
})
