import * as m from '#messages'

// What makes a round in the queue more than one that is waiting.

/** a select cannot carry an empty value, so "no filter" needs a name of its own */
export const ALL = 'all'

/** the kinds of round that are more than waiting, in the order their keys stand */
export const MARKS = ['escalated', 'resubmitted', 'supplemented'] as const
export type Mark = (typeof MARKS)[number]

/** the address's word for a mark, where it names one */
export const markOf = (raw: string): Mark | undefined =>
  (MARKS as readonly string[]).includes(raw) ? (raw as Mark) : undefined

export const markLabel = (mark: Mark) =>
  mark === 'escalated'
    ? m.review_markEscalated()
    : mark === 'resubmitted'
      ? m.review_markResubmitted()
      : m.review_markSupplemented()
