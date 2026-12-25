'use client'
import { TaskKey, TaskRow } from '@qualy/plugin-assessment/client/round'
import type { RoundNoticeContext } from '@qualy/plugin-assessment/surfaces'
import { useApiQuery, useDocumentNow, usePageNavigate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Ring } from '@qualy/ui/ring'
import { publicationApi } from './api.ts'
import { listRead } from './reads.ts'
import * as m from '#messages'

// What whoever publishes a round has to do as they open it: a publication was
// to be on show by now, and still waits for them to confirm it.

/** a draft whose time has come while nobody confirmed it */
export default function WaitingNotice({ context }: { context: RoundNoticeContext }) {
  const { batchId, manage } = context
  const query = useApiQuery(publicationApi)
  const navigate = usePageNavigate()
  const now = useDocumentNow()
  const list = useQuery({
    ...query.assessmentPublication.listPublications.queryOptions(listRead(batchId)),
    enabled: manage,
    staleTime: 60_000,
  })
  const late = list.data?.items.find(
    ({ state, opensAt }) => state === 'draft' && opensAt !== null && Date.parse(opensAt) <= now,
  )
  if (late === undefined) return null
  const go = () =>
    navigate('assessment-publication/manage', {
      params: { batchId },
      search: { publication: late.id },
    })
  return (
    <TaskRow
      task={`publication ${late.id}`}
      data-kind="publication-unconfirmed"
      data-testid="publication-notice"
      mark={<Ring size={24} pieces={['due']} mark="due" />}
      title={m.notice_waiting({ name: late.name })}
      where={m.manage_title()}
      note={
        late.stage === null
          ? m.notice_waitingHint()
          : m.notice_waitingStage({ stage: late.stage.name })
      }
      dueAt={null}
      now={now}
      onOpen={go}
      keys={
        <TaskKey strong={false} onPress={go}>
          {m.notice_confirm()}
        </TaskKey>
      }
    />
  )
}
