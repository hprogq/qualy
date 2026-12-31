import { Effect, Stream } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { liveRecord, serveLive } from '@qualy/auth-contract/live'
import { LIVE_CURRENT, LIVE_SUBPROTOCOL, LIVE_SYNC } from '@qualy/api-kit/live-socket'
import { AssessmentLive } from './service.ts'
import type { AssessmentLiveEvent } from './events.ts'

// What is heard on one batch's live channel, and by whom. How a connection to
// it is let in and ended is the same for every channel
// (@qualy/auth-contract/live).

/** who the listener is in the round, as the audience rule reads it */
export interface WatchStanding {
  readonly personal: boolean
  readonly review: boolean
  readonly record: boolean
  readonly manage: boolean
  readonly redetermine: boolean
  readonly readAll: boolean
}

/**
 * Which wake-ups a listener hears. Nothing is disclosed by hearing - what
 * goes down the wire is the kind and nothing else - but a screen woken by
 * every claim in the round would read its whole page for nothing.
 */
export const hears = (
  standing: WatchStanding,
  principal: Principal,
  batchId: string,
  event: AssessmentLiveEvent,
): boolean => {
  if (event.tenantId !== principal.tenantId || event.batchId !== batchId) return false
  // who reads everybody's totals on the results roster: its administrators,
  // whoever re-determines (ruling #33) and whoever views all claims (ruling
  // of 2026-09-29)
  const readsAccounts = standing.manage || standing.redetermine || standing.readAll
  switch (event.kind) {
    case 'review-inbox-changed':
      return standing.review
    // a note among reviewers, of which its subject hears nothing
    case 'advice-changed':
      return standing.review || standing.manage
    case 'review-instance-changed':
      // a round moving is a claim waiting on something else, and on the
      // results roster a total that may have moved
      return standing.review || readsAccounts
    case 'entries-changed':
    case 'result-changed':
      // A participant hears about their own. The people who work the round
      // hear about all of it: a recorder's list, a reviewer's queue and the
      // results roster's totals are drawn from exactly the facts these
      // announce, and gated on membership alone the staff screens never
      // woke at all.
      return (
        standing.review ||
        standing.record ||
        readsAccounts ||
        (standing.personal &&
          (event.subjectUserId === null || event.subjectUserId === principal.userId))
      )
    // the people who work a round list the people it is about; a participant
    // hears of their own standing with their own filings
    case 'roster-changed':
      return standing.record || readsAccounts
    case 'item-changed':
    // part of it is for everybody the round is about, and which part is not
    // told by hearing that something changed
    case 'basis-changed':
      return true
    // which phase the batch is in - and what the timetable says - is not a
    // secret from anybody who may watch the batch at all
    case 'phase-changed':
    case 'plan-changed':
    case 'settings-changed':
      return true
  }
}

const record = liveRecord('qualy.assessment.live', 'assessment live')

export const watchBatch = (input: {
  readonly batchId: string
  /**
   * The listener's standing in the round, or nothing where the batch is not
   * theirs to watch. `capabilitiesFor` is coarse on purpose - "a reviewer
   * here" does not flicker with the phases - and every read a wake-up
   * triggers is authorized on its own.
   */
  readonly standing: (principal: Principal) => Effect.Effect<WatchStanding | undefined>
}) =>
  Effect.gen(function* () {
    const live = yield* AssessmentLive
    const { batchId } = input
    return yield* serveLive({
      subprotocol: LIVE_SUBPROTOCOL,
      seats: live.connections,
      record,
      standing: input.standing,
      listen: Effect.fnUntraced(function* ({ principal, standing, since }) {
        const heard = (event: AssessmentLiveEvent) => hears(standing(), principal, batchId, event)
        const events = yield* live.subscribe
        const messages = events.pipe(
          Stream.filter(heard),
          Stream.map(({ kind }): { readonly kind: string } => ({ kind })),
        )
        // Asked once it is subscribed, so what is announced meanwhile comes
        // twice rather than not at all. A page that was just drawn is told
        // the kinds it missed, which is mostly none, instead of being sent to
        // read everything it has a second time.
        const missed = since === undefined ? undefined : live.missedSince(since)
        if (missed === undefined) return { sync: { kind: LIVE_SYNC }, messages }
        const kinds = new Set(missed.flatMap((event) => (heard(event) ? [event.kind] : [])))
        return {
          sync: { kind: LIVE_CURRENT },
          messages: Stream.concat(
            Stream.fromIterable([...kinds].map((kind): { readonly kind: string } => ({ kind }))),
            messages,
          ),
        }
      }),
    }).pipe(Effect.annotateLogs({ batchId }))
  })
