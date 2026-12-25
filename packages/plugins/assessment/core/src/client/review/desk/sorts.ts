import type { Message } from '@qualy/i18n-contract'
import { ROUND_SORTS, type RoundSort } from '../../../review/round-sorts.ts'
import * as m from '#messages'

// The sorts of round a claim may be here in, in words, and in the order a
// reader counts them: what is ordinary first, what was contested last.

export const SORT_WORD: Readonly<Record<RoundSort, Message>> = {
  first: m.queue_sortFirst,
  again: m.queue_sortAgain,
  added: m.queue_sortAdded,
  raised: m.queue_sortRaised,
  reopened: m.queue_sortReopened,
  appeal: m.queue_sortAppeal,
}

export const SORTS_LISTED: readonly RoundSort[] = [
  'first',
  'again',
  'added',
  'raised',
  'reopened',
  'appeal',
]

export const isSort = (said: string): said is RoundSort =>
  (ROUND_SORTS as readonly string[]).includes(said)

/** how a sort is inked wherever it is a mark: quiet while ordinary, amber once somebody disputes it */
export type SortTone = 'ink' | 'past' | 'faint' | 'due'
export const SORT_TONE: Readonly<Record<RoundSort, SortTone>> = {
  first: 'ink',
  again: 'past',
  added: 'faint',
  raised: 'due',
  reopened: 'due',
  appeal: 'due',
}
