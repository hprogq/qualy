'use client'
import { AsidePart } from '@qualy/ui/folio'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { llmApi } from '../api.ts'
import { PersonalShare } from './PersonalShare.tsx'
import * as m from '#messages'

/** how much of what the reader may use of AI is gone; nothing for whoever cannot use any */
export default function OwnUsage() {
  const query = useApiQuery(llmApi)
  const read = useQuery(query.llmFeatures.ownAllowance.queryOptions({}))
  const allowance = read.data?.allowance
  if (!allowance) return null
  return (
    <AsidePart name={m.usage_title()}>
      <PersonalShare share={allowance} />
    </AsidePart>
  )
}
