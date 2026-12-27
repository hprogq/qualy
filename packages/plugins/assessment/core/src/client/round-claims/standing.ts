import type { Message } from '@qualy/i18n-contract'
import { CLAIM_STATES, type ClaimStanding } from '../../round-claims/states.ts'
import { VERDICTS, type Verdict } from '../../round-claims/verdicts.ts'
import type { ClaimState } from '../claims/model.ts'
import type { PartTone } from '@qualy/web-table/part-bar'
import type { ClaimDto } from './use-round-claims.ts'
import * as m from '#messages'

// How a claim stands to whoever answers for the whole round, and what
// somebody did with one: the words and the inks they have everywhere here.

/** the states a list has claims in, in the order they call for the office */
export const LISTED_STATES = CLAIM_STATES.filter((state) => state !== 'gone')

export const isStanding = (said: string): said is ClaimStanding =>
  (CLAIM_STATES as readonly string[]).includes(said)

/** a state over a list, where nothing more is known than that */
export const STATE_WORD: Readonly<Record<ClaimStanding, Message>> = {
  stuck: m.records_stateStuck,
  owner: m.records_stateOwner,
  review: m.claims_stateReview,
  refused: m.claims_stateRefused,
  settled: m.claims_statePassed,
  off: m.items_statusVoided,
  gone: m.claims_stateGivenUp,
}

export const STATE_TONE: Readonly<Record<ClaimStanding, PartTone>> = {
  stuck: 'halted',
  owner: 'due',
  review: 'ink',
  refused: 'past',
  settled: 'settled',
  off: 'none',
  gone: 'none',
}

/** the ring a claim is drawn with, the same as its owner sees it */
export const RING_OF: Readonly<Record<ClaimStanding, ClaimState>> = {
  stuck: 'todo',
  owner: 'todo',
  review: 'review',
  refused: 'refused',
  settled: 'settled',
  off: 'gone',
  gone: 'gone',
}

/** how one claim stands, in the words that say the most in the least room */
export const standingWord = (claim: Pick<ClaimDto, 'state' | 'wants' | 'recorded'>): string => {
  if (claim.state === 'owner')
    return claim.wants === 'supplement'
      ? m.claims_stateAsked()
      : claim.wants === 'submission'
        ? m.records_takenBack()
        : m.claims_stateReturned()
  if (claim.state === 'settled' && claim.recorded) return m.claims_stateRecorded()
  if (claim.state === 'gone' && claim.recorded) return m.claims_actRevoked()
  return STATE_WORD[claim.state]()
}

export const VERDICT_WORD: Readonly<Record<Verdict, Message>> = {
  back: m.records_verdictBack,
  ask: m.queue_actAskShort,
  raise: m.queue_actRaise,
  refuse: m.queue_actRefuse,
  pass: m.queue_actPass,
  anew: m.records_verdictAnew,
}

export const VERDICT_TONE: Readonly<Record<Verdict, PartTone>> = {
  back: 'halted',
  ask: 'due',
  raise: 'ink',
  refuse: 'past',
  pass: 'settled',
  anew: 'faint',
}

export const isVerdict = (said: string): said is Verdict =>
  (VERDICTS as readonly string[]).includes(said)
