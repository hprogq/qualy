import { Effect } from 'effect'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit } from '@qualy/web-rsc/request'
import { assessmentApi } from '../api.ts'

/** the latest page of the reader's score moves, as the page's own list keeps it (use-score-moves.ts) */
export const readScoreMoves = (batchId: string) => {
  const input = { params: { batchId }, query: {} }
  const key = [...queryKeyOf('assessment', 'listMyScoreMoves', input), 'pages']
  const exit = readApiExit(
    assessmentApi,
    (client) =>
      Effect.map(client.assessment.listMyScoreMoves(input), (page) => ({
        pages: [page],
        pageParams: [null],
      })),
    { key },
  )
  return { key, exit }
}
