'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { LATEST, ownRoundsRead } from './reads.ts'
import { RoundLines } from './RoundLines.tsx'
import * as m from '#messages'

/** the rounds the reader last joined, beside who they are; nothing where there are none */
export default function MyRoundsAside() {
  const query = useApiQuery(assessmentApi)
  const read = useQuery(query.assessment.listMyBatches.queryOptions(ownRoundsRead(1, LATEST)))
  const items = read.data?.items ?? []
  if (items.length === 0) return null
  return (
    <AsidePart
      name={m.person_batchesTab()}
      tools={
        <PageLink
          page="assessment/account-batches"
          unavailable={null}
          className={stylex.props(linkStyles.link).className}
        >
          {m.person_all()}
        </PageLink>
      }
    >
      <RoundLines items={items} />
    </AsidePart>
  )
}
