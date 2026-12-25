import type { Message } from '@qualy/i18n-contract'
import type { ApiError } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import * as m from '#messages'

// Why something could not be done about the staff of a round, as a sentence.
// Keyed by the reasons the server gives: one more without a sentence here
// stops compiling.

type Failure = ApiError<
  typeof assessmentApi,
  'assessment',
  | 'decideAccessChanges'
  | 'turnAccess'
  | 'makeAppointments'
  | 'extendAppointments'
  | 'revokeAppointments'
  | 'importAppointments'
>
type Refused = Extract<Failure, { readonly _tag: 'ASSESSMENT_ACCESS_INVALID' }>

const SENTENCES: Record<Refused['reason'], Message> = {
  'source-not-found': m.access_refusedGone,
  'role-not-usable': m.access_refusedRole,
  'permission-not-known': m.access_refusedOther,
  'permission-not-delegatable': m.access_roleBeyondBatch,
  'node-out-of-batch': m.access_refusedUnit,
  'expiry-in-past': m.access_refusedPast,
  'nothing-left': m.access_refusedNothing,
  'nobody-eligible': m.access_refusedNobody,
  'file-unreadable': m.access_refusedFile,
  'columns-missing': m.access_refusedColumns,
  'lines-wrong': m.access_refusedLines,
  'already-staffed': m.access_refusedStanding,
  'self-adjustment': m.access_refusedSelf,
  'too-many': m.access_refusedMany,
}

/** the sentence for a refusal of this page's own; null for what is said the same everywhere */
export const staffRefusal = (error: { readonly _tag: string }): string | null => {
  switch (error._tag) {
    case 'ASSESSMENT_ACCESS_INVALID':
      return SENTENCES[(error as Refused).reason]()
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return m.access_over()
    default:
      return null
  }
}
