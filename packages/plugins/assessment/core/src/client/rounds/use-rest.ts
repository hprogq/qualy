import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { cursorPages, useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { assessmentApi } from '../api.ts'
import { endedRead } from './reads.ts'
import type { FrontRounds, Round } from './round.ts'

/**
 * The rounds that are over, from where the first page of them stopped: the
 * page of rounds comes with the last ones to end, and the rest is asked for a
 * page at a time by whoever goes down to them.
 */
export const useRestEnded = (q: string, ended: FrontRounds['ended'] | undefined) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const cursor = ended?.nextCursor ?? null
  const rest = useInfiniteQuery({
    queryKey: [...query.assessment.listEndedRounds.key(endedRead(q, cursor ?? '')), 'pages'],
    queryFn: ({ pageParam }) => run(api.assessment.listEndedRounds(endedRead(q, pageParam))),
    initialPageParam: cursor ?? '',
    getNextPageParam: cursorPages.getNextPageParam,
    // nobody has asked for more of them yet
    enabled: false,
  })
  const pages = rest.data?.pages ?? []
  const items: readonly Round[] = pages.flatMap((page) => page.items)
  const more = pages.length === 0 ? cursor !== null : rest.hasNextPage
  return {
    items,
    more,
    failed: rest.isError,
    asking: rest.isFetching,
    ask: () => {
      if (rest.isFetching || !more) return
      void (pages.length === 0 ? rest.refetch() : rest.fetchNextPage())
    },
  }
}
