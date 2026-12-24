'use client'
import type { RoundNoticeContext } from '@qualy/plugin-assessment/surfaces'
import { useApiQuery, useDocumentNow, usePageNavigate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { publicationApi } from './api.ts'
import { NoticeCard } from './NoticeCard.tsx'
import { listRead } from './reads.ts'

// What whoever publishes a round is told as they open it: a publication was
// to be on show by now, and still waits for them to confirm it.

/** a draft whose time has come while nobody confirmed it */
export default function WaitingNotice({ context }: { context: RoundNoticeContext }) {
  const { batchId, manage } = context
  const query = useApiQuery(publicationApi)
  const navigate = usePageNavigate()
  const now = useDocumentNow()
  const list = useQuery({
    ...query.assessmentPublication.listPublications.queryOptions(listRead(batchId, 1)),
    enabled: manage,
    staleTime: 60_000,
  })
  const late = list.data?.items.find(
    ({ state, opensAt }) => state === 'draft' && opensAt !== null && Date.parse(opensAt) <= now,
  )
  if (late === undefined) return null
  return (
    <NoticeCard
      kind="unconfirmed"
      title={m.notice_waiting({ name: late.name })}
      hint={
        late.stage === null
          ? m.notice_waitingHint()
          : m.notice_waitingStage({ stage: late.stage.name })
      }
      action={m.notice_confirm()}
      onAction={() =>
        navigate('assessment-publication/manage', {
          params: { batchId },
          search: { publication: late.id },
        })
      }
    />
  )
}
