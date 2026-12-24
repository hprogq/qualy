import { EXAMPLES_LIMIT } from '../../limits.ts'
import { canonicalJson } from '../draft/content.ts'
import { settled } from '../language/use-outcomes.ts'
import { compileStateOf } from '../workbench/compile-state.ts'
import { choiceOf, takenExamples } from './candidate-review.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// Where a review stands, read once for everything that says it.

/** how the examples of a review stand, counted once for the tab and the way in */
export const tallyOf = ({ rows, choices, tried }: CandidateReview) => ({
  /** what the proposal says something about, or the author rewrote or took out */
  touched: rows.filter((row) => choiceOf(row, choices) !== null).length,
  /** the ones that do not come to what they should */
  failing: [...tried.values()].filter(({ verdict }) => verdict === 'failed' || verdict === 'fix')
    .length,
  settled: settled(tried),
})

/** whether the proposal can be saved as it stands, and what to say about it */
export interface ReviewStanding {
  readonly appliable: boolean
  readonly words: string
}

export const standingOf = (
  review: CandidateReview,
  page: { readonly saving: boolean; readonly stale: boolean; readonly archived: boolean },
): ReviewStanding => {
  const held = (words: string): ReviewStanding => ({ appliable: false, words })
  const free = (words: string): ReviewStanding => ({ appliable: true, words })
  const { proposal, rows, choices, compilation } = review
  if (page.saving) return held(m.editor_draftSaving())
  if (page.archived) return held(m.error_functionArchived())
  if (page.stale) return held(m.review_moved())
  const compiled = compileStateOf(compilation)
  if (compiled === 'failed' || compiled === 'blank') return held(m.review_refusedHeld())
  const examples = takenExamples(rows, choices)
  if (examples.length > EXAMPLES_LIMIT) {
    return held(m.review_tooMany({ count: examples.length, most: EXAMPLES_LIMIT }))
  }
  const taken = { ...proposal.formula, examples }
  if (canonicalJson(taken) === canonicalJson(proposal.base)) return held(m.review_nothing())
  // the server tried it before it was proposed: a page without a compiler can
  // still save it
  if (compiled === 'unavailable') return free(m.compile_unavailable())
  const tally = tallyOf(review)
  if (compiled === 'working' || !tally.settled) return held(m.review_trying())
  return free(
    tally.failing > 0
      ? m.review_failing({ count: tally.failing })
      : m.review_ready({ count: examples.length }),
  )
}
