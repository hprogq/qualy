import type { FormulaContent } from '../../content.ts'
import type { RevisionOrigin } from '../../db/entities.ts'
import type { ExampleReport, FormulaExample } from '../../examples.ts'
import type { FormulaToolchain } from '../../language/index.ts'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { json } from '../db.ts'
import { isoInstant } from '../instant.ts'

// The rows of the library as its queries bring them back, and what a screen
// is told of each.

export interface FunctionRow {
  readonly id: string
  /** the exact published version this draft was forked from, if it was */
  readonly copiedFromVersionId: string | null
  /** the author: who wrote it, and the only person who may edit it */
  readonly createdBy: string
  readonly name: string
  readonly description: string | null
  readonly draftRevision: number
  readonly detailsRevision: number
  readonly archivedAt: Date | null
  readonly updatedAt: Date
  readonly latestVersionNo: number | null
  readonly latestReleaseName: string | null
}

/** a function among a person's others: what it is told, and whether it says what it last published */
export interface ListedRow extends FunctionRow {
  readonly draftParameters: NormalizedInputSchema
  /** null before any publication */
  readonly ahead: boolean | null
}

export interface DraftRow {
  readonly draftLanguage: string
  readonly draftSource: string
  readonly draftParameters: NormalizedInputSchema
  readonly draftExamples: readonly FormulaExample[]
}

/** a function row with everything there is of it */
export type FunctionDetailRow = FunctionRow & DraftRow

/** a content and nothing beside it, whatever row it was read from */
export const contentOf = ({
  language,
  source,
  parameters,
  examples,
}: FormulaContent): FormulaContent => ({ language, source, parameters, examples })

/** the columns a version and a revision keep a content in */
export const contentColumns = (content: FormulaContent) => ({
  language: content.language,
  source: content.source,
  parameters: json(content.parameters),
  examples: json(content.examples),
})

/** the draft of a function, as the content it is */
export const draftOf = (row: DraftRow): FormulaContent => ({
  language: row.draftLanguage,
  source: row.draftSource,
  parameters: row.draftParameters,
  examples: row.draftExamples,
})

/** the columns a function keeps its draft in */
export const draftColumns = (content: FormulaContent) => ({
  draftLanguage: content.language,
  draftSource: content.source,
  draftParameters: json(content.parameters),
  draftExamples: json(content.examples),
})

export interface VersionRow {
  readonly id: string
  readonly versionNo: number
  readonly releaseName: string
  readonly releaseNotes: string | null
  readonly publishedBy: string
  readonly publishedByName: string | null
  readonly publishedAt: Date
  readonly metadataRevision: number
}

export interface VersionDetailRow extends VersionRow, FormulaContent {
  readonly contentSha256: string
  readonly program: Uint8Array
  readonly programSha256: string
  readonly toolchain: FormulaToolchain
  readonly exampleReport: readonly ExampleReport[]
  readonly metadataUpdatedAt: Date | null
  readonly metadataUpdatedBy: string | null
  readonly metadataUpdatedByName: string | null
}

export interface RevisionRow {
  readonly revisionNo: number
  readonly origin: RevisionOrigin
  readonly savedBy: string
  readonly savedByName: string | null
  readonly savedAt: Date
  readonly sourceVersionNo: number | null
  readonly sourceReleaseName: string | null
  readonly sourceDraftRevisionNo: number | null
}

/** a numbered page as a request names it */
export interface PageRequest {
  readonly page?: string | undefined
  readonly limit?: string | undefined
}

/** where a restore reads the state it puts back */
export type RestoreSource =
  | { readonly kind: 'published-version'; readonly versionNo: number }
  | { readonly kind: 'draft-revision'; readonly revisionNo: number }

export const functionDto = (row: FunctionRow) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  authorUserId: row.createdBy,
  status: row.archivedAt === null ? ('active' as const) : ('archived' as const),
  draftRevision: row.draftRevision,
  detailsRevision: row.detailsRevision,
  latestVersionNo: row.latestVersionNo,
  latestReleaseName: row.latestReleaseName,
  updatedAt: isoInstant(row.updatedAt),
})

/** how a draft stands against what was last published */
export type DraftStanding = 'unpublished' | 'ahead' | 'same'

const standingOf = ({ ahead }: ListedRow): DraftStanding =>
  ahead === null ? 'unpublished' : ahead ? 'ahead' : 'same'

export const listedDto = (row: ListedRow) => ({
  ...functionDto(row),
  parameters: row.draftParameters,
  standing: standingOf(row),
})

export const functionDetailDto = (row: FunctionDetailRow) => ({
  ...functionDto(row),
  draft: draftOf(row),
})

export const versionViewDto = (row: VersionRow) => ({
  versionId: row.id,
  versionNo: row.versionNo,
  releaseName: row.releaseName,
  releaseNotes: row.releaseNotes,
  publishedBy: row.publishedBy,
  publishedByName: row.publishedByName,
  publishedAt: isoInstant(row.publishedAt),
  metadataRevision: row.metadataRevision,
})

export const versionDetailDto = (row: VersionDetailRow) => ({
  ...versionViewDto(row),
  ...contentOf(row),
  contentSha256: row.contentSha256,
  program: Buffer.from(row.program).toString('base64'),
  programSha256: row.programSha256,
  toolchain: row.toolchain,
  exampleReport: row.exampleReport,
  metadataUpdatedAt: row.metadataUpdatedAt === null ? null : isoInstant(row.metadataUpdatedAt),
  metadataUpdatedBy: row.metadataUpdatedBy,
  metadataUpdatedByName: row.metadataUpdatedByName,
})

export const revisionViewDto = (row: RevisionRow) => ({
  revisionNo: row.revisionNo,
  origin: row.origin,
  savedBy: row.savedBy,
  savedByName: row.savedByName,
  savedAt: isoInstant(row.savedAt),
  sourceVersion:
    row.sourceVersionNo === null || row.sourceReleaseName === null
      ? null
      : { versionNo: row.sourceVersionNo, releaseName: row.sourceReleaseName },
  sourceDraftRevisionNo: row.sourceDraftRevisionNo,
})

export const revisionDetailDto = (row: RevisionRow & FormulaContent) => ({
  ...revisionViewDto(row),
  ...contentOf(row),
})
