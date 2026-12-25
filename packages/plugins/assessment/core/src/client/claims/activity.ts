import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import type { ActMarkKind } from './ActMark.tsx'
import { changedWord, points } from './words.ts'
import * as m from '#messages'

// What happened to somebody's claims, and what somebody did about other
// people's, said in the words every list of it uses.

export type ActivityItem = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listMyActivity'
>['items'][number]

type Kind = ActivityItem['kind']

/** what was done, by whoever's story it is told in */
const WHAT: Readonly<Record<Kind, readonly [ActMarkKind, () => string]>> = {
  'entry-created': ['saved', m.activity_saved],
  'entry-revised': ['saved', m.activity_saved],
  'entry-submitted': ['sent', m.activity_submitted],
  'entry-withdrawn': ['sent', m.claims_actWithdrawn],
  'entry-abandoned': ['sent', m.claims_actAbandoned],
  'appeal-filed': ['sent', m.claims_actAppealed],
  'supplement-submitted': ['sent', m.claims_actSupplied],
  'supplement-requested': ['asked', m.activity_asked],
  'supplement-cancelled': ['done', m.claims_actAskCancelled],
  'revision-required': ['asked', m.claims_actReturned],
  'review-approved': ['passed', m.activity_approved],
  'review-rejected': ['refused', m.activity_refused],
  'review-escalated': ['raised', m.claims_actRaised],
  'review-reopened': ['done', m.claims_actReopened],
  'recognition-corrected': ['done', m.claims_actRedetermined],
  'approval-revoked': ['refused', m.claims_actApprovalRevoked],
  'rejection-overturned': ['passed', m.claims_actOverturned],
  'entry-recorded': ['passed', m.claims_actRecorded],
  'entry-voided': ['refused', m.activity_revoked],
  'entry-voided-with-item': ['done', m.claims_actItemVoided],
  // told of a reviewer's own doing only
  'review-stage-approved': ['passed', m.activity_approved],
  'review-opinion-rejected': ['refused', m.activity_refused],
  'review-vote-approved': ['passed', m.activity_voteFor],
  'review-vote-rejected': ['refused', m.activity_voteAgainst],
  'supplement-answered': ['sent', m.activity_answered],
}

export const actOf = (row: Pick<ActivityItem, 'kind' | 'changed'>) => {
  const [mark, word] = WHAT[row.kind]
  return {
    mark,
    // handed in again, it is told as that
    what:
      row.kind === 'entry-submitted' && row.changed !== null ? m.activity_resubmitted() : word(),
  }
}

const words = (...said: readonly (string | null)[]): string | null => {
  const kept = [
    ...new Set(said.flatMap((one) => (one === null || one.trim() === '' ? [] : [one.trim()]))),
  ]
  return kept.length === 0 ? null : kept.join(m.claims_reasonJoin())
}

/** what there is to add to what was done: why, what was changed or sent, what it came to */
export const addedTo = (
  row: ActivityItem,
  read: {
    readonly listed: (items: readonly string[]) => string
    readonly moment: (at: number) => string
    /** what the claim counts for now, where this row is how it came to */
    readonly worth?: string | null | undefined
  },
): string | null => {
  switch (row.kind) {
    case 'entry-submitted':
      return row.changed === null || row.changed.length === 0
        ? null
        : changedWord(row.changed, read.listed)
    case 'supplement-submitted':
      return row.answer.length === 0 ? null : read.listed(row.answer)
    case 'supplement-requested':
      return row.perspective === 'reviewer'
        ? row.dueAt === null
          ? null
          : m.deadline_at({ at: read.moment(Date.parse(row.dueAt)) })
        : words(row.comment)
    case 'review-approved':
    case 'entry-recorded':
      // what counts for nothing by its kind has no score to tell
      return read.worth == null || Number(read.worth) === 0
        ? null
        : m.activity_worth({ worth: points(read.worth) })
    default:
      return words(row.reason, row.comment)
  }
}
