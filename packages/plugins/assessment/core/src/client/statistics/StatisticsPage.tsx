'use client'

import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { getApiErrorCode } from '@qualy/web-i18n/format'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useQuery } from '@qualy/web-runtime/query'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { assessmentApi } from '../api.ts'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { holdsStanding } from '../batch/capabilities.ts'
import type { BatchDto } from '../phase/model.ts'
import { ExportStatistics } from './ExportStatistics.tsx'
import { ItemsTab } from './ItemsTab.tsx'
import { frameRead, quotaRead, reviewsRead, spreadRead } from './reads.ts'
import { ReviewsTab } from './ReviewsTab.tsx'
import { ScoresTab } from './ScoresTab.tsx'
import { StatisticsHead } from './StatisticsHead.tsx'
import { useStatisticsPlace } from './use-place.ts'
import { useScope } from './use-scope.ts'
import * as m from '#messages'

// How a round lies as a whole, for whoever runs it and whoever was given its
// figures over some of its people: what everybody came to, what each question
// has to do with it, and how the reviews went.

const styles = stylex.create({
  page: {
    display: 'flex',
    minHeight: '100%',
    flexDirection: 'column',
    paddingBlockEnd: { default: 40, [breakpoints.phone]: 24 },
    containerType: 'inline-size',
    containerName: 'statistics',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '22px', [breakpoints.phone]: '23px' },
    fontVariantNumeric: 'tabular-nums',
  },
  bones: {
    display: 'flex',
    flexDirection: 'column',
    gap: 18,
    padding: { default: 36, [breakpoints.phone]: 16 },
  },
  none: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingBlock: '72px 112px',
    paddingInline: 24,
    textAlign: 'center',
  },
  noneTitle: { margin: 0, fontSize: 18, lineHeight: '26px', fontWeight: 600 },
  noneSays: { margin: 0, color: tokens.surfaceMutedForeground },
})

/** how soon it is asked again while everybody is being scored */
const AGAIN = 1_500

export default function StatisticsPage() {
  return (
    <BatchScreen title={m.statistics_title()} size="full" chrome="none" fill requires="statistics">
      {(batch) => <Statistics key={batch.id} batch={batch} />}
    </BatchScreen>
  )
}

function Statistics({ batch }: { batch: BatchDto }) {
  const batchId = batch.id
  const query = useApiQuery(assessmentApi).assessment
  const failures = useLoadFailure()
  const at = useStatisticsPlace()
  const compact = useIsMobile()
  const [taking, setTaking] = useState(false)
  // begun anew each time it is asked for
  const [turn, setTurn] = useState(0)
  const { tab } = at
  // the reviews are of the round as it stands, whatever the rest is read of
  const source = tab === 'reviews' ? null : at.source
  const frame = useQuery({
    ...query.getStatistics.queryOptions(frameRead(batchId, { source })),
    placeholderData: (before) => before,
  })
  const spread = useQuery({
    ...query.getScoreSpread.queryOptions(spreadRead(batchId, at)),
    enabled: tab === 'scores',
    placeholderData: (before) => before,
    refetchInterval: ({ state }) => (state.data?.ready === false ? AGAIN : false),
  })
  const items = useQuery({
    ...query.getItemStatistics.queryOptions(quotaRead(batchId, at)),
    enabled: tab === 'items',
    placeholderData: (before) => before,
    refetchInterval: ({ state }) => (state.data?.ready === false ? AGAIN : false),
  })
  const reviews = useQuery({
    ...query.getReviewStatistics.queryOptions(reviewsRead(batchId, at)),
    enabled: tab === 'reviews',
    placeholderData: (before) => before,
  })
  const scope = useScope(frame.data, at)
  const shown = tab === 'scores' ? spread : tab === 'items' ? items : reviews
  // a copy somebody took back while it was being read
  const { go } = at
  const gone = [frame.error, shown.error].some(
    (error) => getApiErrorCode(error) === 'ASSESSMENT_KEPT_ROUND_NOT_FOUND',
  )
  useEffect(() => {
    if (!gone) return
    toast.error(m.statistics_copyGone())
    go({ source: null })
  }, [gone, go])

  const failed = !gone && shown.isError && shown.data === undefined
  const waiting = shown.data === undefined || frame.data === undefined
  const working =
    tab !== 'reviews' && !waiting && (shown.data as { ready: boolean }).ready === false
  const body = () => {
    if (batch.status === 'draft')
      return <Nothing title={m.statistics_draft()} says={m.statistics_draftHint()} />
    if (failed)
      return (
        <LoadFailure
          failure={failures.of(shown.error)}
          onRetry={() => void shown.refetch()}
          retrying={shown.isFetching}
        />
      )
    if (waiting)
      return (
        <div
          role="status"
          aria-label={commonMessages.state_loading()}
          {...stylex.props(styles.bones)}
        >
          <Skeleton height={26} width={140} radius={6} />
          <Skeleton height={260} radius={10} />
          <Skeleton height={26} width={90} radius={6} />
          <Skeleton height={300} radius={10} />
        </div>
      )
    if (working)
      return (
        <div role="status">
          <Nothing title={m.statistics_working()} says={m.statistics_workingHint()} />
        </div>
      )
    if (scope.people === 0)
      return scope.all ? (
        <Nothing title={m.statistics_empty()} says={m.statistics_emptyHint()} />
      ) : (
        <Nothing title={m.statistics_nobody()} says={m.statistics_nobodyHint()} />
      )
    if (tab === 'scores')
      return (
        <ScoresTab
          batchId={batchId}
          told={spread.data!}
          at={at}
          scope={scope}
          opens={holdsStanding(batch.capabilities, 'results')}
          compact={compact}
        />
      )
    if (tab === 'items')
      return (
        <ItemsTab
          batchId={batchId}
          told={items.data!}
          opens={holdsStanding(batch.capabilities, 'claims')}
          compact={compact}
        />
      )
    return (
      <ReviewsTab
        batchId={batchId}
        told={reviews.data!}
        at={at}
        opens={holdsStanding(batch.capabilities, 'claims')}
        compact={compact}
      />
    )
  }
  return (
    <Folio>
      <FolioSheet alone label={m.statistics_title()}>
        <FolioBody>
          <div {...stylex.props(styles.page)}>
            <StatisticsHead
              frame={frame.data}
              at={at}
              scope={scope}
              asOf={shown.data?.asOf}
              onExport={() => {
                setTurn((before) => before + 1)
                setTaking(true)
              }}
              compact={compact}
            />
            {body()}
          </div>
        </FolioBody>
      </FolioSheet>
      {turn > 0 && (
        <ExportStatistics
          key={turn}
          open={taking}
          batch={batch}
          frame={frame.data}
          at={at}
          scope={scope}
          asOf={shown.data?.asOf}
          onClose={() => setTaking(false)}
        />
      )}
    </Folio>
  )
}

function Nothing({ title, says }: { title: string; says: string }) {
  return (
    <div {...stylex.props(styles.none)}>
      <h2 {...stylex.props(styles.noneTitle)}>{title}</h2>
      <p {...stylex.props(styles.noneSays)}>{says}</p>
    </div>
  )
}
