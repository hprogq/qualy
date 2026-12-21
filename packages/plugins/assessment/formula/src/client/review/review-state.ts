import type { Tone } from '../WorkbenchLayout.tsx'
import {
  MOST_EXAMPLES,
  appliedTests,
  choiceOf,
  shownOf,
  type ReviewRow,
} from './candidate-review.ts'
import { contractChanges, type ContractChanges } from './contract-diff.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// Where a review stands, read once for everything that says it: the mark
// on a line, the counts on a tab, and the first thing between the proposal
// and the editor on the line at the foot.

export type Verdict = 'passed' | 'failed' | 'fix' | 'unexpected' | 'working' | 'untried'

/** what the proposed source made of one line's example, as it stands */
export const verdictOf = (review: CandidateReview, row: ReviewRow): Verdict => {
  if (review.trial.state === 'running') return 'working'
  if (review.trial.state !== 'done') return 'untried'
  const result = review.trial.results[row.key]
  if (result === undefined) return 'untried'
  if (result.problems !== undefined) return 'fix'
  if (result.passed === true) return 'passed'
  if (result.passed === false || result.refusal !== undefined || result.defect !== undefined)
    return 'failed'
  return 'unexpected'
}

/** how the examples of a review stand, counted once for the tab, the bar and the table */
export const tallyOf = (review: CandidateReview) => {
  let failed = 0
  let unfit = 0
  let tried = 0
  let touched = 0
  for (const row of review.rows) {
    // what the proposal says something about, or the author rewrote or took out
    if (choiceOf(row, review.choices) !== null) touched++
    if (shownOf(row, review.choices) === null) continue
    const verdict = verdictOf(review, row)
    if (verdict === 'failed') failed++
    else if (verdict === 'fix') unfit++
    if (verdict !== 'working' && verdict !== 'untried') tried++
  }
  return { failed, unfit, tried, touched }
}

/**
 * What of the proposal is headed for the editor: its source, where that is
 * not what it was made from, and the examples, where the set on show is
 * another than the editor's - what still waits counted as it is shown, so
 * the way in says the same thing from the first look to the last decision.
 */
export const scopeOf = (review: CandidateReview) => ({
  code: review.proposal.source !== review.proposal.base.source,
  examples:
    JSON.stringify(review.rows.flatMap((row) => shownOf(row, review.choices) ?? [])) !==
    JSON.stringify(review.proposal.base.tests),
})

/** how many findings a refused proposal carries, for the tab that leads to them */
export const findingsOf = (review: CandidateReview): number => {
  if (review.trial.state !== 'refused') return 0
  const refusal = (review.trial.cause ?? {}) as {
    readonly diagnostics?: readonly unknown[]
    readonly issues?: readonly unknown[]
  }
  return (refusal.diagnostics?.length ?? 0) + (refusal.issues?.length ?? 0)
}

/** what a review's proposal changes in the contract, once both sides are known */
export const changesOf = (review: CandidateReview, locale: string): ContractChanges | null => {
  const contract = 'contract' in review.trial ? review.trial.contract : undefined
  return contract === undefined || review.base === undefined
    ? null
    : contractChanges(review.base, contract, locale)
}

/** where a review stands: the first thing between the proposal and the editor */
export interface ReviewStanding {
  readonly state:
    | 'busy'
    | 'held'
    | 'moved'
    | 'trying'
    | 'unavailable'
    | 'refused'
    | 'archived'
    | 'pending'
    | 'nothing'
    | 'too-many'
    | 'failing'
    | 'ready'
  readonly tone: Tone
  readonly words: string
  /** whether the proposal can go into the editor as it stands */
  readonly appliable: boolean
}

export const standingOf = (
  review: CandidateReview,
  editor: { readonly moved: boolean; readonly archived: boolean },
): ReviewStanding => {
  const trial = review.trial
  if (review.proposal.busy !== undefined) {
    return { state: 'busy', tone: 'working', words: review.proposal.busy, appliable: false }
  }
  // Made from what the editor no longer holds: it would replace what the
  // author wrote since, unseen, so it does not go in whatever else is true.
  if (editor.moved) {
    return { state: 'moved', tone: 'warn', words: m.review_moved(), appliable: false }
  }
  if (review.proposal.applyHeld !== undefined) {
    return { state: 'held', tone: 'warn', words: review.proposal.applyHeld, appliable: false }
  }
  if (trial.state === 'running') {
    return { state: 'trying', tone: 'working', words: m.review_trying(), appliable: false }
  }
  if (trial.state === 'unavailable') {
    return {
      state: 'unavailable',
      tone: 'warn',
      words: m.error_compileUnavailable(),
      appliable: false,
    }
  }
  if (trial.state === 'refused') {
    return { state: 'refused', tone: 'bad', words: m.review_refusedHeld(), appliable: false }
  }
  if (editor.archived) {
    return { state: 'archived', tone: 'quiet', words: m.error_functionArchived(), appliable: false }
  }
  if (review.pending > 0) {
    return {
      state: 'pending',
      tone: 'warn',
      words: m.review_pending({ count: review.pending }),
      appliable: false,
    }
  }
  // the author took none of it, and the source is what it was: nothing would change
  const scope = scopeOf(review)
  if (!scope.code && !scope.examples) {
    return { state: 'nothing', tone: 'quiet', words: m.review_nothing(), appliable: false }
  }
  const total = appliedTests(review.rows, review.choices).length
  if (total > MOST_EXAMPLES) {
    return {
      state: 'too-many',
      tone: 'bad',
      words: m.review_tooMany({ count: total, most: MOST_EXAMPLES }),
      appliable: false,
    }
  }
  const tally = tallyOf(review)
  if (tally.failed + tally.unfit > 0) {
    return {
      state: 'failing',
      tone: 'warn',
      words: m.review_failing({ count: tally.failed + tally.unfit }),
      appliable: true,
    }
  }
  return {
    state: 'ready',
    tone: 'good',
    words: tally.tried === 0 ? m.review_readyBare() : m.review_ready({ count: tally.tried }),
    appliable: true,
  }
}
