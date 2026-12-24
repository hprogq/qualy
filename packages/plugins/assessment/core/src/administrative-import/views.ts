import type { EntryStatus } from '../entry/db.ts'
import type { ImportStanding } from './db.ts'

// An import as staff are shown it: what the file says, what would refuse it,
// and what came of it.

export interface ImportIssue {
  readonly severity: 'error' | 'warning'
  readonly field: string | null
  readonly reason: string
  /** a calculator's own words, when the refusal is its */
  readonly detail?: string
}

/** what a preview answers, assembled */
export interface AdministrativeImportPreview {
  readonly item: { readonly id: string; readonly title: string; readonly revisionId: string }
  readonly summary: {
    readonly rows: number
    readonly valid: number
    readonly warnings: number
    readonly errors: number
  }
  readonly rows: readonly {
    readonly rowNo: number
    readonly businessNo: string
    readonly displayNameFromFile: string
    readonly matchedParticipant: {
      readonly id: string
      readonly displayName: string
      readonly businessNo: string | null
    } | null
    readonly payloadPreview: Record<string, unknown>
    readonly recognitionPreview: Record<string, unknown>
    readonly basis: string
    readonly issues: readonly ImportIssue[]
  }[]
  readonly canCommit: boolean
}

export type Standing = Omit<ImportStanding, 'importId'>

/** the original file's identity, which is part of the list of names it holds */
export type AdministrativeImportSource =
  | { readonly available: false }
  | {
      readonly available: true
      readonly filename: string
      readonly size: string
      readonly integrity: { readonly algorithm: string; readonly value: string } | null
    }

/** one import in the history of a round */
export interface AdministrativeImportView {
  readonly id: string
  readonly item: { readonly id: string; readonly title: string }
  readonly source: AdministrativeImportSource
  readonly actor: { readonly id: string; readonly name: string } | null
  readonly createdAt: string
  readonly importedCount: number
  readonly standing: Standing
}

/** one import, whole */
export interface AdministrativeImportDetail {
  readonly id: string
  readonly batchId: string
  readonly item: { readonly id: string; readonly title: string }
  readonly itemRevision: { readonly id: string; readonly revisionNo: number }
  readonly source: AdministrativeImportSource &
    ({ readonly available: false } | { readonly available: true; readonly attachmentId: string })
  readonly actor: { readonly id: string; readonly name: string } | null
  readonly createdAt: string
  readonly defaultBasis: string | null
  readonly importedCount: number
  readonly standing: Standing
  readonly reversals: readonly {
    readonly id: string
    readonly actor: { readonly id: string; readonly name: string } | null
    readonly reason: string | null
    readonly affectedCount: number
    readonly createdAt: string
  }[]
  readonly capabilities: {
    /** something is still in effect and this reader may withdraw all of it now */
    readonly reverse: boolean
  }
}

/** one row of an import, and the fact it became */
export interface AdministrativeImportRowView {
  readonly rowNo: number
  readonly entryId: string
  readonly participant: {
    readonly id: string
    readonly displayName: string
    readonly businessNo: string | null
  }
  /** what the file said, kept as written */
  readonly businessNoSnapshot: string | null
  readonly displayNameSnapshot: string | null
  readonly status: EntryStatus
  readonly recognition: {
    readonly id: string
    readonly itemRevisionId: string
    readonly values: Record<string, unknown>
    readonly fields: readonly { readonly id: string; readonly schema: unknown }[]
  } | null
}
