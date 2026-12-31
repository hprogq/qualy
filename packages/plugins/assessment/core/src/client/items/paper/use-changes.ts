import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useSettled } from '@qualy/ui/use-settled'
import { assessmentApi } from '../../api.ts'

export const KINDS = ['all', 'item', 'group'] as const

export type Kind = (typeof KINDS)[number]

/** the changes there are, narrowed and a page at a time */
export const usePaperChanges = (batchId: string, kind: Kind, find: string) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const search = useSettled(find.trim())
  const params = { batchId }
  const asked = {
    ...(kind === 'all' ? {} : { kind }),
    ...(search === '' ? {} : { search }),
  }
  const read = useInfiniteQuery({
    queryKey: query.assessment.listPaperChanges.key({ params, query: asked }),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listPaperChanges({
          params,
          query: pageParam === null ? asked : { ...asked, cursor: pageParam },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  })
  return { read, changes: read.data?.pages.flatMap(({ items }) => items) ?? [] }
}
