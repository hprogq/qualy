import type { ProposedExample } from '../../surfaces.ts'
import type { DraftExample } from '../draft/content.ts'
import type { GridRow } from '../examples/ExampleGrid.tsx'
import { choiceOf, shownOf, type ReviewRow } from './candidate-review.ts'
import { DidMark } from './DidMark.tsx'
import type { CandidateReview } from './use-candidate-review.ts'

export const asDraft = (key: string, example: ProposedExample): DraftExample => ({
  key,
  ...example,
})

/** one row as the table draws it; what is taken away still says what it was */
export const rowOf = (
  review: CandidateReview,
  row: ReviewRow,
  index: number,
): Omit<GridRow, 'acts'> => {
  const decision = choiceOf(row, review.choices)
  const shown = shownOf(row, review.choices)
  return {
    key: row.key,
    index,
    example: asDraft(row.key, (shown ?? row.before ?? row.after)!),
    tried: review.tried.get(row.key),
    gone: shown === null,
    was: row.kind === 'change' && decision !== 'rejected' ? row.before : null,
    writable: decision === 'custom',
    ...(row.kind === 'keep' ? {} : { aside: <DidMark kind={row.kind} /> }),
  }
}
