import { EXAMPLES_LIMIT } from '../../limits.ts'
import { canonicalJson } from '../draft/content.ts'
import { settled } from '../language/use-outcomes.ts'
import { compileStateOf } from '../workbench/compile-state.ts'
import type { Verdict } from '../workbench/draft-standing.ts'
import { takenExamples } from './candidate-review.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// Where a review stands, read once for everything that says it.

/** whether the proposal can be saved as it stands, and what to say about it */
export interface ReviewStanding {
  readonly appliable: boolean
  readonly verdict: Verdict
}

/** the ones that do not come to what they should, with what was decided about them */
export const failingOf = ({ tried }: CandidateReview): number =>
  [...tried.values()].filter(({ verdict }) => verdict === 'failed' || verdict === 'fix').length

export const standingOf = (
  review: CandidateReview,
  page: { readonly saving: boolean; readonly stale: boolean; readonly archived: boolean },
): ReviewStanding => {
  const said = (
    appliable: boolean,
    tone: Verdict['tone'],
    words: string,
    about: Verdict['about'] = null,
  ): ReviewStanding => ({ appliable, verdict: { tone, words, about } })
  const { proposal, rows, choices, compilation, tried } = review
  if (page.saving) return said(false, 'working', m.editor_draftSaving())
  if (page.archived) return said(false, 'warn', m.error_functionArchived())
  if (page.stale) return said(false, 'warn', m.review_moved())
  const compiled = compileStateOf(compilation)
  if (compiled === 'failed' || compiled === 'blank') {
    return said(false, 'bad', m.review_refusedHeld(), 'problems')
  }
  const examples = takenExamples(rows, choices)
  if (examples.length > EXAMPLES_LIMIT) {
    return said(
      false,
      'warn',
      m.review_tooMany({ count: examples.length, most: EXAMPLES_LIMIT }),
      'examples',
    )
  }
  const taken = { ...proposal.formula, examples }
  if (canonicalJson(taken) === canonicalJson(proposal.base)) {
    return said(false, 'quiet', m.review_nothing())
  }
  // the server tried it before it was proposed: a page without a compiler can
  // still save it
  if (compiled === 'unavailable') return said(true, 'warn', m.compile_unavailable())
  if (compiled === 'working' || !settled(tried)) return said(false, 'working', m.review_trying())
  const failing = failingOf(review)
  return failing > 0
    ? said(true, 'bad', m.review_failingAfter({ count: failing }), 'examples')
    : said(true, 'good', m.review_passesAfter())
}
