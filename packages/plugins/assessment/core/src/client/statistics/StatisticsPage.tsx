'use client'

import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { UsersIcon } from 'lucide-react'
import { LoadFailure, ScreenFill, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { getApiErrorCode } from '@qualy/web-i18n/format'
import { useQuery } from '@qualy/web-runtime/query'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Nothing, type NothingState } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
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
import { StatisticsOutline } from './StatisticsOutline.tsx'
import { useStatisticsPlace } from './use-place.ts'
import { ScopeStrip } from './ScopeStrip.tsx'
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
})

/** how soon it is asked again while everybody is being scored */
const AGAIN = 1_500

export default function StatisticsPage() {
  return (
    <>
      <ScreenFill />
      <BatchScreen title={m.statistics_title()} chrome="none" requires="statistics">
        {(batch) => <Statistics key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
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
  // said on in the head while the next side of the page is on its way
  const [asOf, setAsOf] = useState(shown.data?.asOf)
  if (shown.data !== undefined && shown.data.asOf !== asOf) setAsOf(shown.data.asOf)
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
      return <Blank state="shut" title={m.statistics_draft()} says={m.statistics_draftHint()} />
    if (failed)
      return (
        <LoadFailure
          failure={failures.of(shown.error)}
          onRetry={() => void shown.refetch()}
          retrying={shown.isFetching}
        />
      )
    if (waiting) return <StatisticsOutline tab={tab} />
    if (working)
      return (
        <Blank state="working" title={m.statistics_working()} says={m.statistics_workingHint()} />
      )
    if (scope.people === 0)
      return scope.all ? (
        <Blank state="none" title={m.statistics_empty()} says={m.statistics_emptyHint()} />
      ) : (
        <Blank state="narrowed" title={m.statistics_nobody()} says={m.statistics_nobodyHint()} />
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
              asOf={failed || batch.status === 'draft' ? undefined : (asOf ?? null)}
              onExport={() => {
                setTurn((before) => before + 1)
                setTaking(true)
              }}
              compact={compact}
            />
            {body()}
            <ScopeStrip scope={scope} />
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

/** a page of statistics with none to show, and why */
function Blank(told: { state: NothingState; title: string; says: string }) {
  return <Nothing fills headingLevel={2} icon={UsersIcon} {...told} />
}
