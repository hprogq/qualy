import * as m from '#messages'

// What is wrong with a file, or with a row of it, in the reader's words.
//
// The server names a problem with a stable code and the column it is about;
// this is the one place those become sentences. A code this build has no
// words for still says its own name, because a row that is refused without a
// reason is the failure this list exists to prevent.

export interface ImportIssue {
  readonly severity: 'error' | 'warning'
  readonly field: string | null
  readonly reason: string
  readonly detail?: string | undefined
}

/** what is said of a row, or of the file, as it is */
const WHOLE: Readonly<Record<string, () => string>> = {
  'self-record-refused': m.office_whySelf,
  'basis-required': m.record_import_reason_basisRequired,
  'max-entries-reached': m.record_import_reason_maxEntriesReached,
  'entry-ceiling-reached': m.record_import_reason_maxEntriesReached,
  'account-ceiling-reached': m.record_import_reason_accountCeilingReached,
  'duplicate-in-file': m.record_import_reason_duplicateInFile,
  'participant-out-of-scope': m.office_whyPerson,
  'phase-closed': m.office_shut,
  'no-active-phase': m.office_shut,
  'item-out-of-scope': m.office_whyItem,
  'permission-not-held': m.office_whyScope,
  'attachment-required': m.office_importNeedsFiles,
  'not-xlsx': m.record_import_reason_notXlsx,
  'file-too-large': m.record_import_reason_fileTooLarge,
  'source-too-large': m.record_import_reason_fileTooLarge,
  'too-many-rows': m.record_import_reason_tooManyRows,
  'too-many-columns': m.record_import_reason_tooManyColumns,
  'too-many-sheets': m.record_import_reason_tooManySheets,
  'too-many-cells': m.record_import_reason_tooManyCells,
  'data-sheet-missing': m.record_import_reason_dataSheetMissing,
  'extra-sheet': m.record_import_reason_extraSheet,
  'extra-column': m.record_import_reason_extraColumn,
  'column-missing': m.record_import_reason_columnMissing,
  'column-unknown': m.record_import_reason_columnUnknown,
  'column-header-mismatch': m.record_import_reason_columnHeaderMismatch,
  'metadata-missing': m.record_import_reason_metadataMissing,
  'metadata-corrupt': m.record_import_reason_metadataCorrupt,
  'unsupported-template-version': m.record_import_reason_unsupportedTemplateVersion,
  'template-for-another-item': m.record_import_reason_templateForAnotherItem,
  'source-unavailable': m.record_import_reason_sourceUnavailable,
  'no-rows': m.record_import_reason_noRows,
}

/** what is said of one cell, after the name of its column */
const CELL: Readonly<Record<string, () => string>> = {
  'recognition-required': m.record_import_reason_required,
  missing: m.record_import_reason_required,
  required: m.record_import_reason_required,
  'decimal-syntax': m.record_import_reason_decimalSyntax,
  'integer-syntax': m.record_import_reason_integerSyntax,
  'integer-range': m.record_import_reason_integerRange,
  'date-syntax': m.record_import_reason_dateSyntax,
  'not-a-date': m.record_import_reason_dateSyntax,
  'choice-unknown': m.record_import_reason_choiceUnknown,
  'boolean-syntax': m.record_import_reason_booleanSyntax,
  'out-of-range': m.record_import_reason_outOfRange,
  'out-of-material-range': m.record_import_reason_outOfMaterialRange,
  'too-long': m.record_import_reason_tooLong,
  'too-short': m.record_import_reason_tooShort,
  'pattern-mismatch': m.record_import_reason_patternMismatch,
  'formula-not-allowed': m.record_import_reason_formulaNotAllowed,
  'percent-not-allowed': m.record_import_reason_percentNotAllowed,
  'cell-too-long': m.record_import_reason_cellTooLong,
  'cell-error': m.record_import_reason_cellError,
  unreadable: m.record_import_reason_unreadable,
}

export interface IssueWords {
  /** what an organization calls the number a person is known by */
  readonly number: string
  /** the words at the top of a column, by the field it is */
  readonly columns: ReadonlyMap<string, string>
  /** who a row was found to be, whatever the file calls them */
  readonly found?: string | null
}

/** the name of the column a problem is in, where it is in one of them */
const columnOf = (field: string | null, { number, columns }: IssueWords): string | null => {
  if (field === null || field === 'recognition') return null
  if (field === 'businessNo') return number
  if (field === 'displayName') return m.record_import_columnName()
  if (field === 'basis') return m.office_basis()
  return columns.get(field) ?? field.replace(/^(evidence|recognition)\./, '')
}

export const sayIssue = (issue: ImportIssue, words: IssueWords): string => {
  const { reason, field } = issue
  const { number, found = null } = words
  switch (reason) {
    case 'participant-not-found':
      return m.office_importNotYours({ number })
    case 'business-no-required':
      return m.office_importNoNumber({ number })
    case 'name-mismatch':
      return found === null
        ? m.record_import_reason_nameMismatch()
        : m.office_importNamed({ name: found })
    case 'determination-refused':
      return m.record_import_reason_determinationRefused({ detail: issue.detail ?? '' })
  }
  const whole = Object.hasOwn(WHOLE, reason) ? WHOLE[reason] : undefined
  if (whole !== undefined) return whole()
  const cell = Object.hasOwn(CELL, reason)
    ? CELL[reason]!()
    : m.record_import_reason_other({ reason })
  const column = columnOf(field, words)
  return column === null ? cell : m.office_importIn({ column, reason: cell })
}
