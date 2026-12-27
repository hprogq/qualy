import type { Effect } from 'effect'
import { assertNever, getApiErrorCode, type UseCaseApiFailure } from '@qualy/web-i18n'
import type { ClientOf } from '@qualy/web-runtime/api'
import type { directoryApi } from './api.ts'
import type { Options } from './window/model.ts'
import * as m from '#messages'

// What stands in the way of an import, in the reader's words.

export interface IssueLike {
  readonly field: string | null
  readonly reason: string
  readonly detail?: string | undefined
  /** the row a cell-level refusal points at, when the engine says */
  readonly rowNo?: number | null | undefined
}

/** the cell a refusal points at, as a spreadsheet names it, or none */
const cellOf = (issue: IssueLike): string =>
  issue.field !== null && issue.rowNo !== null && issue.rowNo !== undefined
    ? `${issue.field}${String(issue.rowNo)}`
    : 'none'

const FIELD_WORDS = {
  displayName: m.field_displayName,
  userType: m.field_userType,
  organization: m.field_organization,
} as const

/** the sentence for one problem; `businessNo` is the tenant's word for a person's identifier */
export const issueText = (issue: IssueLike, businessNo: string): string => {
  switch (issue.reason) {
    case 'business-no-required':
      return m.issue_businessNoRequired({ businessNo })
    case 'business-no-too-long':
      return m.issue_businessNoTooLong({ businessNo })
    case 'duplicate-in-file':
      return m.issue_duplicateInFile({ businessNo, row: issue.detail ?? '' })
    case 'display-name-required':
      return m.issue_displayNameRequired()
    case 'display-name-too-long':
      return m.issue_displayNameTooLong()
    case 'org-level-required':
      return m.issue_orgLevelRequired()
    case 'org-name-too-long':
      return m.issue_orgNameTooLong()
    case 'control-character':
      return m.issue_controlCharacter()
    case 'too-many-cells':
      return m.issue_tooManyCells()
    case 'not-xlsx':
      return m.issue_notXlsx()
    case 'file-too-large':
    case 'source-too-large':
      return m.issue_fileTooLarge()
    case 'too-many-sheets':
      return m.issue_tooManySheets()
    case 'sheet-missing':
      return m.issue_sheetMissing()
    case 'too-many-rows':
      return m.issue_tooManyRows()
    case 'too-many-columns':
      return m.issue_tooManyColumns()
    case 'cell-too-long':
      return m.issue_cellTooLong({ cell: cellOf(issue) })
    case 'formula-not-allowed':
      return m.issue_formulaNotAllowed({ cell: cellOf(issue) })
    case 'cell-error':
      return m.issue_cellError({ cell: cellOf(issue) })
    case 'header-row-out-of-range':
      return m.issue_headerRowOutOfRange()
    case 'unreadable':
      return m.issue_unreadable()
    case 'user-conflict':
      return m.issue_userConflict({
        businessNo,
        fields: (issue.detail ?? '')
          .split(',')
          .filter((field) => field !== '')
          .map((field) =>
            Object.hasOwn(FIELD_WORDS, field)
              ? FIELD_WORDS[field as keyof typeof FIELD_WORDS]()
              : field,
          )
          .join('/'),
      })
    case 'business-no-taken':
      return m.issue_businessNoTaken({ businessNo })
    case 'node-type-conflict':
      return m.issue_nodeTypeConflict({ path: issue.detail ?? '' })
    case 'unit-out-of-reach':
      return m.issue_unitOutOfReach({ path: issue.detail ?? '' })
    case 'placement-out-of-reach':
      return m.issue_placementOutOfReach({ path: issue.detail ?? '' })
    default:
      return m.issue_other({ reason: issue.reason })
  }
}

type Calls = ClientOf<typeof directoryApi>['directory']
type Refusal = UseCaseApiFailure<
  Effect.Error<ReturnType<Calls['commitUserImport' | 'previewUserImport']>>
>

/** why an import was not made */
export const importRefusalWords = (error: Refusal): string => {
  switch (error._tag) {
    case 'USER_IMPORT_BUSY':
      return m.error_busy()
    case 'USER_IMPORT_INVALID':
      return m.error_invalid()
    case 'USER_IMPORT_MAPPING_INVALID':
      return m.error_mappingInvalid()
    case 'USER_IMPORT_PLAN_CHANGED':
      return m.error_planChanged()
    case 'USER_IMPORT_SOURCE_UNAVAILABLE':
      return m.error_sourceUnavailable()
    case 'USER_IMPORT_SOURCE_USED':
      return m.error_sourceUsed()
    default:
      return assertNever(error)
  }
}

const isIssue = (value: unknown): value is IssueLike =>
  typeof value === 'object' && value !== null && 'reason' in value
/** the problems a refusal of the file itself lists, read without trusting its shape */
const issuesOf = (error: unknown): readonly IssueLike[] =>
  typeof error === 'object' && error !== null && 'issues' in error && Array.isArray(error.issues)
    ? error.issues.filter(isIssue)
    : []

/** why a file cannot be read; null where the asking itself failed */
export const workbookRefusal = (
  error: unknown,
  businessNo: string,
): { readonly title: string; readonly says: string | null } | null => {
  switch (getApiErrorCode(error)) {
    case 'USER_IMPORT_INVALID': {
      const [first] = issuesOf(error)
      return {
        title: m.sheet_unreadableTitle(),
        says: first === undefined ? null : issueText(first, businessNo),
      }
    }
    case 'USER_IMPORT_SOURCE_UNAVAILABLE':
      return { title: m.sheet_sourceGoneTitle(), says: m.error_sourceUnavailable() }
    case 'USER_IMPORT_SOURCE_USED':
      return { title: m.win_usedTitle(), says: m.error_sourceUsed() }
    case 'USER_IMPORT_BUSY':
      return { title: m.win_busyTitle(), says: m.error_busy() }
    default:
      return null
  }
}

/** why what was said of the columns does not hold together; null where the asking itself failed */
export const importRefusal = (
  error: unknown,
  { orgTypes, userTypes }: Pick<Options, 'orgTypes' | 'userTypes'>,
  businessNo: string,
): string | null => {
  const refused = workbookRefusal(error, businessNo)
  if (refused !== null) return refused.says ?? refused.title
  if (getApiErrorCode(error) !== 'USER_IMPORT_MAPPING_INVALID') return null
  const { reason, subject } = error as { reason: string; subject: string | null }
  const kind = orgTypes.find(({ id }) => id === subject)?.name ?? ''
  switch (reason) {
    case 'chain-broken':
    case 'chain-ambiguous':
      return m.win_chainBroken({ kind })
    case 'column-repeated':
      return m.win_columnTwice({ column: subject ?? '' })
    case 'placement':
      return m.win_placement({ kind })
    case 'user-type-missing':
    case 'user-type-disabled':
    case 'user-type-system':
      return m.win_typeGone({ name: userTypes.find(({ id }) => id === subject)?.name ?? '' })
    default:
      return m.error_mappingInvalid()
  }
}
