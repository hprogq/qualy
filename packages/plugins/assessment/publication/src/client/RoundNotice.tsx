'use client'
import { TaskKey, TaskRow } from '@qualy/plugin-assessment/client/round'
import type { RoundNoticeContext } from '@qualy/plugin-assessment/surfaces'
import { useApiQuery, useDocumentNow, usePageNavigate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Ring } from '@qualy/ui/ring'
import { publicationApi } from './api.ts'
import { mineRead } from './reads.ts'
import * as m from '#messages'

// What one of a round's people has to do about its publications: look at the
// one that is on show, until they have.

export default function RoundNotice({ context }: { context: RoundNoticeContext }) {
  const { batchId, personal } = context
  const query = useApiQuery(publicationApi)
  const navigate = usePageNavigate()
  const now = useDocumentNow()
  const list = useQuery({
    ...query.assessmentPublication.listMyPublications.queryOptions(mineRead(batchId)),
    enabled: personal,
    staleTime: 60_000,
  })
  // nobody is sent to look at one they are not in
  const open = list.data?.publications.find(
    ({ state, seenAt, total }) => state === 'open' && seenAt === null && total !== null,
  )
  if (open === undefined) return null
  const go = () => navigate('assessment-publication/round', { params: { batchId } })
  return (
    <TaskRow
      task={`publication ${open.id}`}
      data-kind="publication"
      data-testid="publication-notice"
      mark={<Ring size={24} pieces={['due']} mark="due" />}
      title={open.name}
      where={m.page_title()}
      note={m.notice_unseen()}
      dueAt={open.closesAt === null ? null : Date.parse(open.closesAt)}
      now={now}
      onOpen={go}
      keys={
        <TaskKey strong={open.closesAt !== null} onPress={go}>
          {m.notice_read()}
        </TaskKey>
      }
    />
  )
}
