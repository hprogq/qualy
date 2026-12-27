import { readsOf } from '@qualy/web-rsc/reads'
import { assessmentApi } from '../api.ts'

const reads = readsOf(assessmentApi, 'assessment')

/** the latest page of the reader's score moves, as the page's own list keeps it (use-score-moves.ts) */
export const readScoreMoves = (batchId: string) => {
  const input = { params: { batchId }, query: {} }
  return reads.pages(
    'listMyScoreMoves',
    input,
    'pages',
    (client) => client.assessment.listMyScoreMoves(input),
    null,
  )
}
