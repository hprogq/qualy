'use client'

import * as stylex from '@stylexjs/stylex'
import { type ReactNode, useEffect, useState } from 'react'
import { AsyncSection } from '@qualy/ui/admin'
import { Skeleton } from '@qualy/ui/skeleton'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, useApiQuery, useLoadFailure, usePageRouteParams } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { roundNoticeSlot } from '../surfaces.ts'
import { assessmentApi } from './api.ts'
import { BatchFlow } from './batch/BatchFlow.tsx'
import { BatchScreen } from './batch/BatchScreen.tsx'
import { type AdminAlerts, owesAdministration, useAdminAlerts } from './batch/admin-alerts.ts'
import { useBatchLive } from './live.ts'
import { OVERVIEW_FRESH_MS, overviewReads } from './overview-reads.ts'
import { Activity } from './overview/Activity.tsx'
import { BatchNote, type DrawnNote } from './overview/BatchNote.tsx'
import { Todo } from './overview/Todo.tsx'
import type { OverviewDto } from './overview/model.ts'

// The batch's front page as one desk (§32.73, laid out to design 2a/2b):
// the page description says what stands on the desk, the body starts
// straight at the work, and the stage plan keeps to the side - a column
// beside the desk on a wide screen, a strip above it on a phone. The top
// bar already names the current stage, so the page does not say it twice.

const wide = '@media (min-width: 1024px)'

const styles = stylex.create({
  desk: {
    display: 'grid',
    gap: {
      default: 24,
      [wide]: 48,
    },
    gridTemplateColumns: {
      default: null,
      [wide]: 'minmax(0, 1fr) 17.25rem',
    },
  },
  main: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: {
      default: 20,
      [wide]: 32,
    },
  },
  aside: {
    display: {
      default: 'none',
      [wide]: 'block',
    },
  },
  asideTitle: {
    paddingBottom: 12,
    fontSize: 14,
    fontWeight: 600,
  },
  asideSkeletons: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  asideSkeletonLine: {
    height: 20,
    width: '100%',
  },
  // The plan is a list of what has happened and what is to come, not a thing
  // with a face: given a sheet of its own it read as a third card competing
  // with the two that carry the work. It stands on the page's own ground, and
  // only clears its rail - the mark sits ON the column's leading edge, so
  // with no inset at all the dot hangs off the column.
  asidePlan: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    paddingInlineStart: 4,
  },
})

export default function BatchOverviewPage({ drawnNote }: { drawnNote?: DrawnNote } = {}) {
  const { batchId } = usePageRouteParams('batchId')
  const query = useApiQuery(assessmentApi)
  const [activityWake, setActivityWake] = useState(0)

  // the reads and their freshness are the server's too (overview-reads.ts)
  const reads = overviewReads(batchId, { lane: 'all', page: undefined })
  const plan = useQuery({
    ...query.assessment.getTimeline.queryOptions(reads.timeline),
    staleTime: OVERVIEW_FRESH_MS,
  })
  const timeline = plan.data?.timeline ?? []
  const overview = useQuery({
    ...query.assessment.getMyOverview.queryOptions(reads.overview),
    staleTime: OVERVIEW_FRESH_MS,
  })

  const { live } = useBatchLive(batchId, ({ kinds, stale }) => {
    const moves = [
      'sync',
      'phase-changed',
      'entries-changed',
      'result-changed',
      'review-inbox-changed',
      'review-instance-changed',
    ] as const
    if (!moves.some((kind) => kinds.has(kind))) return
    stale(query.assessment.getMyOverview.key({ params: { batchId } }))
    setActivityWake((value) => value + 1)
  })

  useEffect(() => {
    if (live) return
    const timer = setInterval(() => setActivityWake((value) => value + 1), OVERVIEW_FRESH_MS)
    return () => clearInterval(timer)
  }, [live])

  return (
    <BatchScreen title={m.overview_tab()} description={m.overview_hint()}>
      {(batch) => (
        <div {...stylex.props(styles.desk)}>
          {/* No plan here on a phone: the band at the top of the screen is
              the window's own head there, and it already carries the stage,
              its clock and the way to the whole flow. Saying it again as the
              first thing on the page pushed what the reader came for below
              the fold. */}
          <div {...stylex.props(styles.main)}>
            <UiSlot
              token={roundNoticeSlot}
              context={{
                batchId,
                personal: batch.capabilities.personal,
                manage: batch.capabilities.manage,
              }}
              waitForFirstPaint
            />
            <MyDesk
              batchId={batchId}
              overview={overview}
              activityWake={activityWake}
              manage={batch.capabilities.manage}
              owed={owesAdministration(batch)}
              note={
                batch.descriptionMd !== null && batch.descriptionMd.trim() !== '' ? (
                  <BatchNote
                    text={batch.descriptionMd.trim()}
                    drawn={
                      drawnNote?.text === batch.descriptionMd.trim() ? drawnNote.drawn : undefined
                    }
                  />
                ) : null
              }
            />
          </div>

          <aside {...stylex.props(styles.aside)}>
            <h2 {...stylex.props(styles.asideTitle)}>{m.flow_title()}</h2>
            {plan.isPending ? (
              <div {...stylex.props(styles.asideSkeletons)}>
                <Skeleton className={stylex.props(styles.asideSkeletonLine).className} />
                <Skeleton className={stylex.props(styles.asideSkeletonLine).className} />
                <Skeleton className={stylex.props(styles.asideSkeletonLine).className} />
              </div>
            ) : (
              <div {...stylex.props(styles.asidePlan)}>
                <BatchFlow timeline={timeline} keepPast={1} />
              </div>
            )}
          </aside>
        </div>
      )}
    </BatchScreen>
  )
}

/**
 * The desk itself: what needs the reader's hand, grouped by the standing
 * it speaks to, then one merged feed of what lately happened around them.
 * Full histories stay on the claim and the round.
 *
 * Whoever administers the batch has a lane of their own on it (§32.97):
 * what stops the round going on that only an administrator can mend, each
 * said in one line with the way to the page that mends it. An administrator
 * with no other standing here has that lane and nothing else - the feed is
 * of one's own claims and reviews, and they have none.
 */
function MyDesk({
  batchId,
  overview,
  activityWake,
  manage,
  owed,
  note,
}: {
  batchId: string
  overview: DeskRead
  activityWake: number
  /** the reader administers this batch, by the batch's own word */
  manage: boolean
  /** and the batch can still be mended, so what it owes is worth asking for */
  owed: boolean
  /** what the batch's managers wrote about it, when they wrote anything */
  note: ReactNode
}) {
  // the administrator's counts are asked for by administrators only: to
  // anybody else every one of those reads is a refusal
  return manage ? (
    <AdministeredDesk
      batchId={batchId}
      overview={overview}
      activityWake={activityWake}
      owed={owed}
      note={note}
    />
  ) : (
    <Desk
      batchId={batchId}
      overview={overview}
      activityWake={activityWake}
      alerts={null}
      note={note}
    />
  )
}

/**
 * An administrator's desk. On an archived batch it is still there - a
 * manager with no other standing would otherwise meet an empty page - and
 * says there is nothing to do, since nothing it would list can be mended.
 */
function AdministeredDesk({
  batchId,
  overview,
  activityWake,
  owed,
  note,
}: {
  batchId: string
  overview: DeskRead
  activityWake: number
  owed: boolean
  note: ReactNode
}) {
  const alerts = useAdminAlerts(batchId, owed)
  return (
    <Desk
      batchId={batchId}
      overview={overview}
      activityWake={activityWake}
      alerts={alerts}
      note={note}
    />
  )
}

/** the reader's desk as the page read it */
interface DeskRead {
  data: OverviewDto | undefined
  isPending: boolean
  isError: boolean
  isFetching: boolean
  error: unknown
  refetch: () => unknown
}

function Desk({
  batchId,
  overview,
  activityWake,
  alerts,
  note,
}: {
  batchId: string
  overview: DeskRead
  activityWake: number
  /** what the batch's administrators owe it, when the reader is one */
  alerts: AdminAlerts | null
  /** the batch's note, which stands under what needs doing */
  note: ReactNode
}) {
  const failure = useLoadFailure()
  const desk = overview.data
  // somebody with a claim or a review here, or a desk still on its way:
  // they have a story of their own to follow below the rows
  const own = desk === undefined || desk.participant !== null || desk.reviewer !== null
  if (overview.isError && desk === undefined) {
    return (
      <>
        <AsyncSection
          pending={false}
          error={failure.of(overview.error)}
          framed
          retrying={overview.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void overview.refetch()}
        >
          {null}
        </AsyncSection>
        {note}
      </>
    )
  }
  // somebody here with no standing on the desk reads the note and the
  // stage plan alone
  if (!own && alerts === null) return note
  return (
    <>
      <Todo
        batchId={batchId}
        desk={desk}
        alerts={alerts}
        pending={overview.isPending || alerts?.pending === true}
      />
      {note}
      {own && <Activity batchId={batchId} desk={desk} wake={activityWake} />}
    </>
  )
}
