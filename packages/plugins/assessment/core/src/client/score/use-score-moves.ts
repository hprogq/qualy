import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'

/**
 * How the reader's total came about, the latest first, a page at a time. The
 * first page carries the line of the total, and is what a server hands over
 * (score-moves.server.ts), under this very key.
 */
export const useScoreMoves = (batchId: string, every: number) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const params = { batchId }
  return useInfiniteQuery({
    // the pages of a list are kept apart from a single page of it
    queryKey: [...query.assessment.listMyScoreMoves.key({ params, query: {} }), 'pages'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listMyScoreMoves({
          params,
          query: pageParam === null ? {} : { cursor: pageParam },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: every,
  })
}
