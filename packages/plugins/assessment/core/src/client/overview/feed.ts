import type { Message } from '@qualy/i18n-contract'
import { formatDateTime } from '@qualy/web-i18n'
import * as m from '#messages'
import { calendarDaysBetween, yearOf } from '../batch/zone.ts'
import type { ActivityItem } from './model.ts'

// How the feed says what happened, and which day it says it under.

export const SAID: Record<
  'participant' | 'reviewer',
  Partial<Record<ActivityItem['kind'], Message>>
> = {
  participant: {
    'entry-created': m.activity_entryCreated,
    'entry-revised': m.activity_entryRevised,
    'entry-submitted': m.activity_entrySubmitted,
    'entry-withdrawn': m.activity_entryWithdrawn,
    'entry-abandoned': m.activity_entryAbandoned,
    'entry-voided': m.activity_entryVoided,
    'entry-voided-with-item': m.activity_entryVoidedWithItem,
    'review-approved': m.activity_reviewApproved,
    'review-rejected': m.activity_reviewRejected,
    'review-escalated': m.activity_reviewEscalated,
    'appeal-filed': m.activity_appealFiled,
    'review-reopened': m.activity_reviewReopened,
    'recognition-corrected': m.activity_recognitionCorrected,
    'approval-revoked': m.activity_approvalRevoked,
    'rejection-overturned': m.activity_rejectionOverturned,
    'supplement-requested': m.activity_supplementRequested,
    'supplement-submitted': m.activity_supplementSubmitted,
    'supplement-cancelled': m.activity_supplementCancelled,
    'revision-required': m.activity_revisionRequired,
  },
  reviewer: {
    'review-approved': m.activity_reviewerApproved,
    'review-stage-approved': m.activity_reviewerStageApproved,
    'review-rejected': m.activity_reviewerRejected,
    'review-escalated': m.activity_reviewerEscalated,
    'review-opinion-rejected': m.activity_reviewerOpinionRejected,
    'supplement-requested': m.activity_reviewerSupplementRequested,
    'supplement-cancelled': m.activity_reviewerSupplementCancelled,
    'supplement-answered': m.activity_reviewerSupplementAnswered,
    'review-vote-approved': m.activity_reviewerVoteApproved,
    'review-vote-rejected': m.activity_reviewerVoteRejected,
  },
}

export const clockOf = (iso: string, locale: string, zone: string | undefined) =>
  formatDateTime(new Date(iso), locale, 'clock-local', zone)

/** the feed's days are the batch's days (`zone`), not the reader's */
export function groupByDay(
  rows: readonly ActivityItem[],
  locale: string,
  zone: string | undefined,
  now: number,
): readonly { key: string; label: string; aside: string | null; items: ActivityItem[] }[] {
  /**
   * Which day a row belongs to, said the way a person says it.
   *
   * `9/1` was the wrong answer twice over: it is the shape of a clock time,
   * which is what every row under it already carries, and a bare pair of
   * numbers is not how anybody names a day out loud. So the date is spelled
   * (`9月1日`, `September 1`) and the weekday rides beside it in a quieter
   * tone - reading a feed, which weekday something happened on is most of
   * what "when" means. Today and yesterday keep their words and take the
   * date as the quiet half instead, because those two are the days a reader
   * does not have to work out.
   */
  const dayOf = (iso: string) => {
    const at = new Date(iso)
    const diff = calendarDaysBetween(at.getTime(), now, zone)
    const spelled = formatDateTime(
      at,
      locale,
      yearOf(at.getTime(), zone) === yearOf(now, zone) ? 'month-day' : 'long-date',
      zone,
    )
    const weekday = formatDateTime(at, locale, 'weekday-short', zone)
    if (diff === 0) return { key: 'today', label: m.overview_today(), aside: spelled }
    if (diff === 1) return { key: 'yesterday', label: m.overview_yesterday(), aside: spelled }
    return { key: spelled, label: spelled, aside: weekday }
  }
  const groups: { key: string; label: string; aside: string | null; items: ActivityItem[] }[] = []
  for (const row of rows) {
    const day = dayOf(row.at)
    const last = groups[groups.length - 1]
    if (last !== undefined && last.key === day.key) last.items.push(row)
    else groups.push({ ...day, items: [row] })
  }
  return groups
}
