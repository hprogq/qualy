import { useInfiniteQuery } from '@tanstack/react-query'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { assessmentApi } from '../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { ChangeList } from '../changes/ChangeList.tsx'
import { actKind, actLines, actTitle } from './act-words.ts'
import * as m from '#messages'

/** everything that was done to the stages since the round was made, latest first */
export function StageChanges({ batchId }: { batchId: string }) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const { moment } = useWhen()
  const params = { batchId }
  const changes = useInfiniteQuery({
    queryKey: query.assessment.listPhaseChanges.key({ params, query: {} }),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listPhaseChanges({
          params,
          query: pageParam === null ? {} : { cursor: pageParam },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
  })
  const acts = changes.data?.pages.flatMap(({ items }) => items) ?? []
  return (
    <ChangeList
      read={changes}
      testId="stage-change"
      changes={acts.map((act) => ({
        id: act.id,
        at: act.at,
        what: actTitle(act),
        lines: [
          ...(act.template === null
            ? []
            : [
                {
                  name: act.template,
                  to: m.stages_count({
                    count: act.edits.filter(({ of }) => of === 'added').length,
                  }),
                },
              ]),
          ...actLines(act, moment),
        ],
        reason: act.reason,
        by: act.actorName,
        kind: actKind(act),
      }))}
    />
  )
}
