import { useInfiniteQuery } from '@tanstack/react-query'
import { useLocale } from '@qualy/web-i18n'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { assessmentApi } from '../api.ts'
import { ChangeList } from '../changes/ChangeList.tsx'
import { changeLines, changeTitle } from './changes.ts'

/** every change of the round's settings since it was made, latest first */
export function ChangesPanel({ batchId }: { batchId: string }) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const locale = useLocale()
  const params = { batchId }
  const changes = useInfiniteQuery({
    queryKey: query.assessment.listBatchChanges.key({ params, query: {} }),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listBatchChanges({
          params,
          query: pageParam === null ? {} : { cursor: pageParam },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
  })
  const rows = changes.data?.pages.flatMap(({ items }) => items) ?? []
  return (
    <ChangeList
      read={changes}
      testId="settings-change"
      changes={rows.map((change) => ({
        id: change.id,
        at: change.at,
        what: changeTitle(change),
        lines: changeLines(change, locale),
        reason: change.reason,
        by: change.actorName,
        kind: change.act,
      }))}
    />
  )
}
