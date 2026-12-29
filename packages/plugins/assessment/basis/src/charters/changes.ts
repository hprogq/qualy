import type { ClauseRow, NewClause } from './db.ts'
import { ownWords } from './tree.ts'

// What becomes of clauses when somebody puts them right, worked out on the
// clauses alone: which rows are written, which go, and what is left out.

/** letters without what is only between them */
const bare = (text: string) => text.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '')

/** a text by its pairs of letters */
const pairsOf = (text: string): ReadonlySet<string> => {
  const letters = [...bare(text)]
  return new Set(
    letters.length === 1 ? letters : letters.slice(1).map((letter, at) => letters[at]! + letter),
  )
}

/** how much two texts have in common, from 0 to 1 */
const common = (left: ReadonlySet<string>, right: ReadonlySet<string>): number => {
  if (left.size + right.size === 0) return 0
  const [few, many] = left.size <= right.size ? [left, right] : [right, left]
  let both = 0
  for (const pair of few) if (many.has(pair)) both += 1
  return (2 * both) / (left.size + right.size)
}

export const likeness = (one: string, other: string): number =>
  bare(one) === bare(other) ? 1 : common(pairsOf(one), pairsOf(other))

/** how much of the shorter of two texts is in the longer one, from 0 to 1 */
const within = (left: ReadonlySet<string>, right: ReadonlySet<string>): number => {
  const [few, many] = left.size <= right.size ? [left, right] : [right, left]
  return few.size === 0 ? 0 : [...few].filter((pair) => many.has(pair)).length / few.size
}

/** two clauses of different regulations that say this much of the same speak of the same thing */
const COUNTERPART = 0.55
/** what the same number says for it, where the words leave it open */
const SAME_NUMBER = 0.04

/**
 * The clause of another regulation that takes the place of one: the one that
 * says the most of the same. A rule grows from one year to the next, so it is
 * as good that most of the old words are in the new ones as that both are
 * equally long; what holds it and everything beside it is worse than it is.
 */
export const counterpartOf = <C extends Pick<ClauseRow, 'kind' | 'path' | 'whole'>>(
  clause: { readonly path: string; readonly body: string },
  among: readonly C[],
): C | null => {
  const pairs = pairsOf(clause.body)
  let [best, worth]: [C | null, number] = [null, COUNTERPART]
  for (const other of among) {
    if (other.kind !== 'clause') continue
    const others = pairsOf(other.whole)
    const said = (common(pairs, others) + within(pairs, others)) / 2
    const all = said + (clause.path !== '' && clause.path === other.path ? SAME_NUMBER : 0)
    if (said >= COUNTERPART && all > worth) [best, worth] = [other, all]
  }
  return best
}

/** two that say so much of the same are one, changed; less where its number is the same as well */
const SAME = 0.6
const SAME_NUMBERED = 0.45
/** a number that stayed says something for it, and never more than what it says */
const NUMBER = 0.1

/** what a clause is known by: its words, or where a section has none its name */
const wordsOf = ({ kind, topic, body }: Pick<NewClause, 'kind' | 'topic' | 'body'>) =>
  (kind === 'section' ? topic : body) ?? ''

/**
 * The clauses of a new edition with the keys of the ones they were before.
 *
 * Articles are renumbered when one is put in between, so a number alone would
 * hand the words of one to the questions that go by another: what a clause
 * says comes first, and the pairs that say the most of the same are made
 * first. Whoever refers to one is shown both texts before anything changes
 * for them, so a pair that is only likely is better than none.
 */
export const carried = (
  clauses: readonly NewClause[],
  before: readonly ClauseRow[],
): readonly NewClause[] => {
  const known = before.map((clause) => ({
    clause,
    said: bare(wordsOf(clause)),
    pairs: pairsOf(wordsOf(clause)),
  }))
  const found: { readonly at: number; readonly was: number; readonly worth: number }[] = []
  for (const [at, clause] of clauses.entries()) {
    const said = bare(wordsOf(clause))
    const pairs = pairsOf(said)
    for (const [was, other] of known.entries()) {
      if (other.clause.kind !== clause.kind) continue
      const numbered = clause.label !== '' && clause.label === other.clause.label
      const alike = said === other.said ? (said === '' ? 0 : 1) : common(pairs, other.pairs)
      if (alike < (numbered ? SAME_NUMBERED : SAME)) continue
      found.push({ at, was, worth: alike + (numbered ? NUMBER : 0) })
    }
  }
  const keys = new Map<number, ClauseRow>()
  const taken = new Set<number>()
  // of two that are as good, the one that stands nearer to where it stood
  const apart = ({ at, was }: { readonly at: number; readonly was: number }) =>
    Math.abs(at / clauses.length - was / known.length)
  for (const { at, was } of found.toSorted((a, b) => b.worth - a.worth || apart(a) - apart(b))) {
    if (keys.has(at) || taken.has(was)) continue
    keys.set(at, known[was]!.clause)
    taken.add(was)
  }
  return clauses.map((clause, at) => {
    const was = keys.get(at)
    if (was === undefined) return clause
    // what somebody called it still holds where it says the same
    const topic =
      !was.topicDrafted && was.topic !== '' && bare(was.body) === bare(clause.body ?? '')
        ? { topic: was.topic, topicDrafted: false }
        : {}
    return { ...clause, key: was.key, ...topic }
  })
}

export type Change =
  | { readonly kind: 'added'; readonly now: ClauseRow }
  | { readonly kind: 'removed'; readonly was: ClauseRow }
  | { readonly kind: 'changed'; readonly was: ClauseRow; readonly now: ClauseRow }
  | { readonly kind: 'same'; readonly was: ClauseRow; readonly now: ClauseRow }

/** whether a clause says what it said, under the same number */
const saysTheSame = (was: ClauseRow, now: ClauseRow): boolean =>
  was.label === now.label && ownWords(was) === ownWords(now)

/** what became of every clause between two editions, in the order of the later one */
export const changesBetween = (
  before: readonly ClauseRow[],
  after: readonly ClauseRow[],
): readonly Change[] => {
  const was = new Map(before.map((clause) => [clause.key, clause]))
  const is = new Set(after.map(({ key }) => key))
  const changes: Change[] = []
  let at = 0
  /** those that are gone stand where they stood */
  const passed = (until: number) => {
    for (; at < before.length && before[at]!.position < until; at++) {
      const clause = before[at]!
      if (!is.has(clause.key)) changes.push({ kind: 'removed', was: clause })
    }
  }
  for (const now of after) {
    const then = was.get(now.key)
    if (then !== undefined) passed(then.position)
    changes.push(
      then === undefined
        ? { kind: 'added', now }
        : { kind: saysTheSame(then, now) ? 'same' : 'changed', was: then, now },
    )
  }
  passed(Number.POSITIVE_INFINITY)
  return changes
}

/** what a place reads in the words of a clause, once somebody has said what it is */
export const putRight = (
  body: string,
  doubt: { readonly before: string; readonly after: string; readonly readings: readonly string[] },
  settled: string,
): string | null => {
  const was = doubt.readings[0] ?? ''
  if (was === settled) return body
  // the more of what surrounds it is found again, the surer it is the place
  for (const around of [8, 4, 2, 0]) {
    const [before, after] = [
      doubt.before.slice(Math.max(0, doubt.before.length - around)),
      doubt.after.slice(0, around),
    ]
    const whole = before + was + after
    if (whole.trim() === '' || (around === 0 && was === '')) continue
    const at = body.indexOf(whole)
    if (at === -1 || body.indexOf(whole, at + 1) !== -1) continue
    return body.slice(0, at) + before + settled + after + body.slice(at + whole.length)
  }
  return null
}
