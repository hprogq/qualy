'use client'
import * as stylex from '@stylexjs/stylex'
import { TriangleAlertIcon } from 'lucide-react'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { llmApi } from './api.ts'
import * as m from '#messages'

// Beside the settings' entry, only while an administrator has something to
// confirm again (§32.111 ⑦). On, off and never turned on are not news.

// the id a page's own entry is given
const ENTRY = 'llm/tenant/nav'
const styles = stylex.create({
  icon: { flexShrink: 0, width: 15, height: 15, color: tokens.warningForeground },
})

export default function AttentionBadge({ context }: { context?: NavigationBadgeContext }) {
  return context?.navigationId === ENTRY ? <Attention /> : null
}

function Attention() {
  const query = useApiQuery(llmApi)
  const attention = useQuery({
    ...query.llmFeatures.attention.queryOptions(),
    staleTime: 60_000,
  })
  if (attention.data?.needsAttention !== true) return null
  return (
    <TriangleAlertIcon
      role="img"
      aria-label={m.ai_attention()}
      data-testid="ai-attention"
      {...stylex.props(styles.icon)}
    />
  )
}
