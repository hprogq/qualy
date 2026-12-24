import type { SupportedLocale } from '@qualy/i18n-contract'
import { formatDateTime } from '@qualy/web-i18n'
import * as m from '#messages'
import { yearOf } from '../../batch/zone.ts'
import { ownReviewEventMessage, reviewEventMessage } from '../../review/events.ts'

// How a claim's account words what happened, and when.

/**
 * One event's headline in the right voice: the reader's own acts speak to
 * them where the reader is the filer, and carry the actor's name for
 * everybody else.
 */
export const actTitle = (
  event: { kind: string; actorName?: string | null; byRound?: boolean },
  subject: string | undefined,
): string => {
  const own = subject === undefined ? ownReviewEventMessage(event.kind) : undefined
  if (own !== undefined) return own()
  const said = reviewEventMessage(event.kind, event.actorName != null, event.byRound === true)
  return said.message(
    said.needsActor
      ? {
          who: event.actorName ?? (event.byRound === true ? m.event_somebody : m.event_reviewer)(),
        }
      : {},
  )
}

/** what to call the words one act carries */
export const commentLabelOf = (kind: string) =>
  kind === 'appealed'
    ? m.entry_appealReason
    : kind === 'reopened'
      ? m.staff_reopenReason
      : kind === 'superseded-by-redetermination'
        ? m.staff_redetermineReason
        : kind === 'escalated'
          ? m.review_escalateReason
          : kind === 'rerouted' || kind === 'cancelled-item-voided'
            ? m.entry_trailReasonLabel
            : m.review_comment

/** what a round that revisited a result did to it, in words */
export const roundEffectMessage = (effect: 'upheld' | 'corrected' | 'revoked' | 'overturned') =>
  effect === 'upheld'
    ? m.entry_effectUpheld
    : effect === 'corrected'
      ? m.entry_effectCorrected
      : effect === 'revoked'
        ? m.entry_effectRevoked
        : m.entry_effectOverturned

/**
 * A record's clock: to the second, because records are compared and cited,
 * and with the year whenever it is not this one - "12/31" across a year
 * boundary reads as the wrong year with no warning. On the batch's clock.
 */
export const timeOf = (iso: string, locale: SupportedLocale, zone: string | undefined): string => {
  const then = new Date(iso)
  return formatDateTime(
    then,
    locale,
    yearOf(then.getTime(), zone) === yearOf(Date.now(), zone)
      ? 'numeric-time'
      : 'numeric-year-time',
    zone,
  )
}
