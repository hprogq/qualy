'use client'
import { useWhen } from '@qualy/plugin-assessment/client/round'
import type { RoundNoticeContext } from '@qualy/plugin-assessment/surfaces'
import { useApiQuery, usePageNavigate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { publicationApi } from './api.ts'
import { NoticeCard } from './NoticeCard.tsx'
import { mineRead } from './reads.ts'

// What one of a round's people is told of its publications as they open it.

/** the one on show, or the next that is on its way */
export default function RoundNotice({ context }: { context: RoundNoticeContext }) {
  const { batchId, personal } = context
  const query = useApiQuery(publicationApi)
  const navigate = usePageNavigate()
  const { moment } = useWhen()
  const list = useQuery({
    ...query.assessmentPublication.listMyPublications.queryOptions(mineRead(batchId)),
    enabled: personal,
    staleTime: 60_000,
  })
  const publications = list.data?.publications ?? []
  const open = publications.find(({ state }) => state === 'open')
  if (open !== undefined) {
    return (
      <NoticeCard
        kind="open"
        title={m.notice_open({ name: open.name })}
        hint={
          open.closesAt === null
            ? m.notice_openHint()
            : m.notice_openUntil({ to: moment(Date.parse(open.closesAt)) })
        }
        action={m.notice_read()}
        onAction={() => navigate('assessment-publication/round', { params: { batchId } })}
      />
    )
  }
  const coming = publications.find(({ state }) => state === 'scheduled')
  if (coming === undefined || coming.opensAt === null) return null
  return (
    <NoticeCard
      kind="coming"
      title={m.notice_coming({ name: coming.name })}
      hint={m.notice_comingAt({ at: moment(Date.parse(coming.opensAt)) })}
    />
  )
}
