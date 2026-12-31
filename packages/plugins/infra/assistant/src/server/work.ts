import { Schema as S } from 'effect'
import { Place } from '../view.ts'
import type { ChangeRow } from './changes.ts'
import type { Conversation } from './db.ts'

// What a conversation is about, kept beside its messages: what was decided,
// what was brought, what is still being asked. The messages say all of it as
// well; this is what is shown of them at a glance, and what a new conversation
// takes along when an old one has become too long.
//
// What it is for and what was done are not in here: the first message and the
// changes themselves say that. No model is asked to keep any of it. It would
// take a step of its own to do so, and the person would wait for it.

export const Reference = S.Struct({
  ...Place.fields,
  name: S.String,
  version: S.optional(S.String),
  position: S.optional(S.String),
  within: S.optional(Place),
})
export type Reference = typeof Reference.Type

const Decision = S.Struct({ statement: S.String, evidence: S.String })
const Result = S.Struct({
  /** `ability.operation`, as in the terms */
  operation: S.String,
  object: S.Struct({
    type: S.String,
    id: S.optional(S.String),
    name: S.String,
    version: S.optional(S.String),
    within: S.optional(Place),
  }),
  /** what the change was for, as its card said it */
  note: S.optional(S.String),
})
const Summary = S.Struct({
  /** in the words the person began with */
  goal: S.String,
  decisions: S.Array(Decision),
  sources: S.Array(Reference),
  results: S.Array(Result),
})
export type Summary = typeof Summary.Type

export const Work = S.Struct({
  decisions: S.Array(Decision),
  sources: S.Array(Reference),
  /** the questions a turn waits on, by the calls that asked them */
  pending: S.Array(S.Struct({ callId: S.String, question: S.String, options: S.Array(S.String) })),
  /** what this conversation went on from, as it was then */
  carried: S.optional(Summary),
})
export type Work = typeof Work.Type

export const blank: Work = { decisions: [], sources: [], pending: [] }
const decode = S.decodeUnknownSync(Work)
export const workOf = (row: Pick<Conversation, 'workRecord'>): Work => decode(row.workRecord)

/** what was brought, once each, as it was the last time */
export const sourcesWith = (work: Work, added: readonly Reference[]): readonly Reference[] => {
  const keyOf = ({ type, id, position }: Reference) => JSON.stringify([type, id, position])
  return [...new Map([...work.sources, ...added].map((one) => [keyOf(one), one])).values()]
}

/** as much of a first message as says what it is about; the rest of it may be a document */
const GOAL = 1000

/** all of it, with what was brought along; everything that was done, in the order it was */
export const summaryOf = (work: Work, begun: string, changes: readonly ChangeRow[]): Summary => {
  const { carried } = work
  const words = Array.from(begun.trim())
  return {
    // one that goes on from another is still for what that one was
    goal: carried?.goal || words.slice(0, GOAL).join('') + (words.length > GOAL ? '…' : ''),
    decisions: [...(carried?.decisions ?? []), ...work.decisions],
    sources: [...(carried?.sources ?? []), ...work.sources],
    results: [
      ...(carried?.results ?? []),
      ...changes.flatMap(({ status, operation, lines, note }) =>
        status === 'done'
          ? lines.flatMap(({ object, left }) => (left ? [] : [{ operation, object, note }]))
          : [],
      ),
    ],
  }
}
