'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { isRecordId, useApiQuery, usePageRouteParams } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { owesAdministration, useAdminAlerts } from '../batch/admin-alerts.ts'
import { useNow } from '../batch/use-now.ts'
import { OVERVIEW_FRESH_MS, overviewReads } from '../overview-reads.ts'
import { tasksOf } from './tasks.ts'

// How many things wait on the reader in this round, beside the name of the
// page that lists them all: the same rows, counted, on every page of the
// round, and there until they are done.
//
// It arrives rather than blinks in when it was not known as the rail was
// drawn, as the count beside the reviews does.
const arrive = stylex.keyframes({
  from: { opacity: 0, transform: 'scale(0.6)' },
  to: { opacity: 1, transform: 'scale(1)' },
})

const styles = stylex.create({
  count: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    boxSizing: 'border-box',
    minWidth: 20,
    borderRadius: 10,
    paddingInline: 6,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 600,
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 22%, transparent)`,
  },
  arriving: {
    animationName: { default: arrive, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '150ms',
    animationTimingFunction: 'ease-out',
  },
})

// the slot hands its context over as one prop, the entry's id inside it
export default function DeskBadge({ context }: { context?: NavigationBadgeContext }) {
  if (context?.navigationId !== 'assessment/batch-overview/rail') return null
  return <Open />
}

function Open() {
  const { batchId } = usePageRouteParams('batchId')
  // an address that names no round has nothing waiting in it
  return isRecordId(batchId) ? <Count batchId={batchId} /> : null
}

function Count({ batchId }: { batchId: string }) {
  const query = useApiQuery(assessmentApi)
  const listed = useList()
  const now = useNow()
  const reads = overviewReads(batchId)
  const round = useQuery({
    ...query.assessment.getBatch.queryOptions({ params: { batchId } }),
    staleTime: 30_000,
  })
  const plan = useQuery({
    ...query.assessment.getTimeline.queryOptions(reads.timeline),
    staleTime: OVERVIEW_FRESH_MS,
  })
  const desk = useQuery({
    ...query.assessment.getMyOverview.queryOptions(reads.overview),
    staleTime: OVERVIEW_FRESH_MS,
    refetchInterval: 30_000,
  })
  const batch = round.data?.batch
  const manage = batch?.capabilities.manage === true
  const alerts = useAdminAlerts(batchId, batch !== undefined && owesAdministration(batch))
  // what is counted comes from several places, and a part of it is no count:
  // it stood at two and was five a moment later
  const whole = desk.data !== undefined && plan.data !== undefined && !(manage && alerts.pending)
  const [waited] = useState(() => !whole)
  // a round that is over asks nothing of anybody
  if (batch === undefined || batch.status === 'archived' || !whole) return null
  const waiting = tasksOf({
    desk: desk.data,
    alerts: manage ? alerts : null,
    stages: plan.data?.timeline ?? [],
    now,
    listed,
  }).length
  if (waiting === 0) return null
  return (
    <span
      {...stylex.props(styles.count, waited && styles.arriving)}
      data-testid="desk-badge"
      data-count={waiting}
    >
      {waiting}
    </span>
  )
}
