import { Schema as S } from 'effect'
import type { ChangeRow } from './changes.ts'
import type { Conversation } from './db.ts'

// What a conversation is about, kept beside its messages: the goal, what was
// decided, what was brought, what is still being asked. The messages say all
// of it as well; this is what is shown of them at a glance, and what a new
// conversation takes along when an old one has become too long.
//
// What was done is not in here. The changes themselves say that.

export const Reference = S.Struct({
  type: S.String,
  id: S.String,
  name: S.String,
  version: S.optional(S.String),
  position: S.optional(S.String),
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
  }),
})
const Summary = S.Struct({
  goal: S.String,
  decisions: S.Array(Decision),
  sources: S.Array(Reference),
  results: S.Array(Result),
})
export type Summary = typeof Summary.Type

export const Work = S.Struct({
  goal: S.String,
  decisions: S.Array(Decision),
  sources: S.Array(Reference),
  /** the questions a turn waits on, by the calls that asked them */
  pending: S.Array(S.Struct({ callId: S.String, question: S.String, options: S.Array(S.String) })),
  /** what this conversation went on from, as it was then */
  carried: S.optional(Summary),
})
export type Work = typeof Work.Type

export const blank: Work = { goal: '', decisions: [], sources: [], pending: [] }
const decode = S.decodeUnknownSync(Work)
export const workOf = (row: Pick<Conversation, 'workRecord'>): Work => decode(row.workRecord)

/** what was brought, once each, as it was the last time */
export const sourcesWith = (work: Work, added: readonly Reference[]): readonly Reference[] => {
  const keyOf = ({ type, id }: Reference) => JSON.stringify([type, id])
  return [...new Map([...work.sources, ...added].map((one) => [keyOf(one), one])).values()]
}

/** all of it, with what was brought along; the last thing done to each object */
export const summaryOf = (work: Work, changes: readonly ChangeRow[]): Summary => {
  const { carried } = work
  const results = new Map<string, Summary['results'][number]>()
  const done = changes.filter(({ status }) => status === 'done')
  for (const { operation, object } of [...(carried?.results ?? []), ...done]) {
    const key = JSON.stringify([object.type, object.id ?? object.name])
    results.delete(key)
    results.set(key, { operation, object })
  }
  return {
    goal: work.goal || (carried?.goal ?? ''),
    decisions: [...(carried?.decisions ?? []), ...work.decisions],
    sources: [...(carried?.sources ?? []), ...work.sources],
    results: [...results.values()],
  }
}
