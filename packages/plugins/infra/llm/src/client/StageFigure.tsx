'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { HandDue } from '@qualy/ui/folio'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { llmApi } from './api.ts'
import { stageOf } from './stage.ts'
import * as m from '#messages'

/** whether AI is in use, or waits for somebody, beside the page that decides it */
export default function StageFigure({ context }: { context: NavigationBadgeContext }) {
  return context.navigationId === 'llm/tenant/nav' ? <Stands /> : null
}

function Stands() {
  const { data } = useQuery(useApiQuery(llmApi).llmFeatures.settings.queryOptions())
  if (data === undefined) return null
  switch (stageOf(data)) {
    case 'before':
      return m.state_before()
    case 'off':
      return m.ai_state_off()
    case 'paused':
      return <HandDue>{m.ai_state_paused()}</HandDue>
    case 'on':
      // an ability of it waits, while the rest goes on
      return data.needsAttention ? <HandDue>{m.ai_attention()}</HandDue> : m.ai_state_on()
  }
}
