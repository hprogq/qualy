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
    /** rows that name somebody and say nothing of them, which are passed over */
    readonly blank: number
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
