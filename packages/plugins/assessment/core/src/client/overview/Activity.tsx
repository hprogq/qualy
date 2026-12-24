import * as stylex from '@stylexjs/stylex'
import { HistoryIcon } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { AsyncSection } from '@qualy/ui/admin'
import { Pager } from '@qualy/ui/pager'
import { Tabs, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  useDocumentNow,
  useLoadFailure,
  usePageQueryState,
  usePageQueryUpdate,
} from '@qualy/web-runtime'
import * as m from '#messages'
import { useBatchZone } from '../batch/zone.ts'
import { UnreadDot } from '../entry/workspace/unread-dot.tsx'
import { ACTIVITY_LANE, ACTIVITY_PAGE, type Lane, laneOf } from '../overview-reads.ts'
import { ActivitySkeleton, FeedRow } from './FeedRow.tsx'
import { clockOf, groupByDay } from './feed.ts'
import type { OverviewDto } from './model.ts'
import { LANE_WORD } from './rows.ts'
import { overviewStyles } from './styles.ts'
import { useActivityFeed } from './use-activity-feed.ts'

// What lately happened around the reader. Full histories stay on the claim
// and the round.

// The batch's front page as one desk (§32.73, laid out to design 2a/2b):
// the page description says what stands on the desk, the body starts
// straight at the work, and the stage plan keeps to the side - a column
// beside the desk on a wide screen, a strip above it on a phone. The top
// bar already names the current stage, so the page does not say it twice.

const wide = '@media (min-width: 1024px)'
const narrow = '@media (max-width: 1023.98px)'

const styles = stylex.create({
  activity: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 12,
    order: { default: null, [narrow]: 3 },
    marginTop: { default: null, [wide]: 16 },
  },
  // the header holds the filter, and on a phone it stays put while the days
  // scroll under it
  activityHead: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 8,
    backgroundColor: tokens.background,
    position: {
      default: null,
      [narrow]: 'sticky',
    },
    top: {
      default: null,
      [narrow]: -24,
    },
    zIndex: {
      default: null,
      [narrow]: 10,
    },
    paddingBlock: {
      default: null,
      [narrow]: 6,
    },
  },
  activityTitle: {
    flexShrink: 0,
    fontSize: 14,
    fontWeight: 600,
  },
  unreadNote: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  headSpacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
})

/** what lately happened around the reader, by the batch's days */
export function Activity({
  batchId,
  desk,
  wake,
}: {
  batchId: string
  desk: OverviewDto | undefined
  /** moves whenever something here may have changed */
  wake: number
}) {
  const locale = useLocale()
  const failure = useLoadFailure()
  const zone = useBatchZone()
  const [laneParam] = usePageQueryState(ACTIVITY_LANE)
  const lane = laneOf(laneParam)
  const [pageParam, setPageParam] = usePageQueryState(ACTIVITY_PAGE)
  const write = usePageQueryUpdate()
  const setLane = (value: Lane) =>
    write({ [ACTIVITY_LANE]: value === 'all' ? '' : value, [ACTIVITY_PAGE]: '' })
  const section = useRef<HTMLElement>(null)
  const { activity, changed, refresh } = useActivityFeed(batchId, lane, pageParam, wake)

  const rows = useMemo(() => activity.data?.items ?? [], [activity.data])
  // "today" as the html said it while the page takes the html over
  const now = useDocumentNow()
  const groups = useMemo(() => groupByDay(rows, locale, zone, now), [rows, locale, zone, now])
  // the unread claims, marked once each: the newest row of that claim in the
  // feed carries the dot, read state stays the version pair's
  const unreadIds = desk?.participant?.unreadEntryIds
  const freshRowIds = useMemo(() => {
    const unread = new Set(unreadIds)
    const marked = new Set<string>()
    const fresh = new Set<string>()
    for (const row of rows) {
      if (row.perspective !== 'participant') continue
      if (!unread.has(row.entryId) || marked.has(row.entryId)) continue
      marked.add(row.entryId)
      fresh.add(row.id + row.kind)
    }
    return fresh
  }, [rows, unreadIds])
  const unread = unreadIds?.length ?? 0
  // somebody who both files and reviews is told which of the two a row is
  const mixed = desk !== undefined && desk.participant !== null && desk.reviewer !== null

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={m.overview_activityTitle()}
      aria-busy={activity.isFetching}
      {...stylex.props(styles.activity)}
    >
      <div {...stylex.props(styles.activityHead)}>
        <h2 {...stylex.props(styles.activityTitle)}>{m.overview_activityTitle()}</h2>
        {unread > 0 && (
          <span
            data-testid="overview-unread"
            data-count={unread}
            {...stylex.props(styles.unreadNote)}
          >
            <UnreadDot />
            {m.overview_activityUnread({ count: unread })}
          </span>
        )}
        <span {...stylex.props(styles.headSpacer)} />
        {mixed && (
          <Tabs variant="segmented" value={lane} onValueChange={(value) => setLane(value as Lane)}>
            <TabsList>
              {(
                [
                  ['all', m.overview_filterAll],
                  ['participant', LANE_WORD.participant],
                  ['reviewer', LANE_WORD.reviewer],
                ] as const
              ).map(([value, label]) => (
                <TabsTrigger key={value} value={value}>
                  {label()}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
      </div>

      {changed && (
        <button
          type="button"
          data-testid="activity-updates"
          onClick={() => void refresh()}
          disabled={activity.isFetching}
          {...stylex.props(overviewStyles.noteKey)}
        >
          {m.overview_activityUpdates()}
        </button>
      )}

      {activity.isPending ? (
        <ActivitySkeleton mixed={mixed} />
      ) : activity.isError && rows.length === 0 ? (
        <AsyncSection
          pending={false}
          error={failure.of(activity.error)}
          framed
          retrying={activity.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void activity.refetch()}
        >
          {null}
        </AsyncSection>
      ) : rows.length === 0 ? (
        // the same card as the desk's "nothing waiting" above it
        <div data-testid="overview-activity-empty" {...stylex.props(overviewStyles.clearCard)}>
          <span {...stylex.props(overviewStyles.clearMark)}>
            <HistoryIcon aria-hidden className={stylex.props(overviewStyles.clearIcon).className} />
          </span>
          <p {...stylex.props(overviewStyles.clearWord)}>{m.overview_activityNone()}</p>
        </div>
      ) : (
        <div {...stylex.props(overviewStyles.card)} data-testid="overview-activity">
          {groups.map((group) => (
            <section key={group.key} {...stylex.props(overviewStyles.day)}>
              <div {...stylex.props(overviewStyles.strip)}>
                <span {...stylex.props(overviewStyles.stripWord)}>{group.label}</span>
                {group.aside !== null && (
                  <span {...stylex.props(overviewStyles.stripAside)}>{group.aside}</span>
                )}
              </div>
              {group.items.map((row) => (
                <FeedRow
                  key={row.id + row.kind}
                  batchId={batchId}
                  row={row}
                  clock={clockOf(row.at, locale, zone)}
                  fresh={freshRowIds.has(row.id + row.kind)}
                  lane={mixed ? LANE_WORD[row.perspective]() : undefined}
                />
              ))}
            </section>
          ))}
          {activity.data && (
            <div {...stylex.props(overviewStyles.feedFoot)}>
              <Pager
                testId="activity-pager"
                label={m.overview_activityTitle()}
                previousLabel={m.action_previousPage()}
                nextLabel={m.action_nextPage()}
                page={activity.data.page}
                pageSize={activity.data.pageSize}
                total={activity.data.total}
                compactBelow={768}
                disabled={activity.isFetching}
                summary={m.review_pageSummary({
                  from:
                    activity.data.total === 0
                      ? 0
                      : (activity.data.page - 1) * activity.data.pageSize + 1,
                  to: (activity.data.page - 1) * activity.data.pageSize + rows.length,
                  total: activity.data.total,
                })}
                onPage={(next) => {
                  section.current?.focus({ preventScroll: true })
                  section.current?.scrollIntoView({ block: 'start' })
                  setPageParam(next === 1 ? '' : String(next))
                }}
              />
            </div>
          )}
        </div>
      )}
    </section>
  )
}
