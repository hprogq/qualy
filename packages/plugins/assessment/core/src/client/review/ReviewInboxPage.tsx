'use client'

import * as stylex from '@stylexjs/stylex'
import { CheckIcon, InboxIcon, LockIcon, SearchIcon, SearchXIcon, ShieldIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Skeleton } from '@qualy/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  usePageRouteParams,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { assessmentApi } from '../api.ts'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { AwaitingSection } from './AwaitingSection.tsx'
import { QueueBoard } from './QueueBoard.tsx'
import { QueueEmpty } from './QueueEmpty.tsx'
import { Filter, StatusFilter } from './QueueFilters.tsx'
import { ALL, markOf } from './marks.ts'
import { ReviewActions } from './ReviewActions.tsx'
import { ReviewDock } from './ReviewDock.tsx'
import {
  queuePlaceOf,
  queueRequestOf,
  validQueueFilters,
  type View,
  viewOf,
} from './inbox-reads.ts'
import { type InboxItemDto, pageNumberOf } from './model.ts'
import { QueueScope, QueueScopeSkeleton } from './queue-board/QueueIndex.tsx'
import { useGroupFind } from './queue-board/use-group-find.ts'
import { QueueSkeleton } from './queue-board/QueueSkeleton.tsx'
import { reviewLayout } from './queue-layout.stylex.ts'
import { rememberQueuePlace } from './queue-place.ts'
import { readRunScope, writeRunScope } from './run-scope.ts'
import { useDraftSweep } from './use-draft.ts'
import { BATCH_NOT_FOUND, type Queue, useQueue } from './use-queue.ts'
import { useReviewSearch } from './use-review-search.ts'

// The queue, laid out three ways: by question so one standard is applied in
// a row, by submitted time to clear a backlog oldest first, by participant
// so one person's duplicates sit next to each other. Every row opens the
// same workbench; the layout only decides which rows it walks in a run.
//
// How much is waiting, and the way to start on it, stand in the band above:
// they are about the whole queue, whichever way it is laid out below.

const TOOLBAR_ROOM = '@container review-board (min-width: 560px)'
const TOOLBAR_MID = '@container review-board (min-width: 560px) and (max-width: 879.98px)'
const BOARD_WIDE = reviewLayout.wide
const FADE_SCROLL_DISTANCE = 64
const FILTER_ONE = 'minmax(0, 1fr)'
const FILTER_TWO = `repeat(2, ${FILTER_ONE})`
const FILTER_THREE = `minmax(0, 1.25fr) ${FILTER_TWO}`

const styles = stylex.create({
  viewsField: { gridArea: 'grouping', minWidth: 0 },
  fill: {
    display: 'flex',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  queue: {
    position: 'relative',
    display: 'flex',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    gap: 16,
    // the board below lays out by this room, and the controls with it, so
    // the keys over the list start where the list does
    containerType: 'inline-size',
    containerName: 'review-board',
  },
  // Give every control a seat at each width, rather than letting flex wrapping
  // produce half rows around the project index.
  controls: (areas: string) => ({
    display: 'grid',
    gridTemplateAreas: {
      default: areas,
      [TOOLBAR_MID]: '"grouping search" "filters filters"',
      [BOARD_WIDE]: '"grouping filters search"',
    },
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) auto',
      [TOOLBAR_MID]: 'minmax(0, 1fr) minmax(0, 15rem)',
      [BOARD_WIDE]: `${reviewLayout.indexWidth} minmax(0, 1fr) minmax(0, 14rem)`,
    },
    alignItems: 'center',
    columnGap: 8,
    rowGap: 8,
  }),
  // Only pin the toolbar when the board can lay it out on one line.
  // Keep the controls and cards in their normal positions before it sticks.
  pinnedControls: {
    position: { default: null, [BOARD_WIDE]: 'sticky' },
    top: { default: null, [BOARD_WIDE]: reviewLayout.toolbarStickyTop },
    zIndex: { default: null, [BOARD_WIDE]: 2 },
    minHeight: { default: null, [BOARD_WIDE]: reviewLayout.controlHeight },
  },
  // Bleed past the card edges. At the foot, let the cards fade in rather
  // than cutting across their borders or text with a hard line. The scrim
  // covers the sticky inset without taking up any space before scrolling.
  toolbarScrim: {
    display: { default: 'none', [BOARD_WIDE]: 'block' },
    position: 'absolute',
    insetBlockStart: `calc(0px - ${reviewLayout.toolbarStickyTop})`,
    insetBlockEnd: 0,
    insetInline: `calc(0px - ${reviewLayout.scrimBleed})`,
    zIndex: -1,
    pointerEvents: 'none',
    backgroundColor: tokens.background,
  },
  // A fixed marker in the queue's flow crosses the scrollport when the
  // toolbar reaches its sticky inset. The extra fade is paint only.
  toolbarMarker: {
    position: 'absolute',
    insetBlockStart: `calc(-1px - ${reviewLayout.toolbarStickyTop})`,
    insetInlineStart: 0,
    width: 1,
    height: 1,
    pointerEvents: 'none',
  },
  toolbarFade: {
    position: 'absolute',
    insetBlockStart: '100%',
    insetInline: 0,
    display: 'grid',
    gridTemplateColumns: `calc(${reviewLayout.indexWidth} + ${reviewLayout.indexGap}) minmax(0, 1fr)`,
    alignItems: 'start',
  },
  fadeEdge: {
    height: reviewLayout.toolbarFadeEdge,
    backgroundImage: `linear-gradient(to bottom, ${tokens.background} calc(100% - 6px), transparent)`,
  },
  resultsFadeEdge: {
    height: `calc(${reviewLayout.toolbarFadeEdge} + ${reviewLayout.pinnedResultsFadeExtra} * var(--review-fade-progress, 0))`,
  },
  filters: (compactColumns: string, middleColumns: string) => ({
    gridArea: 'filters',
    display: { default: 'grid', [BOARD_WIDE]: 'flex' },
    gridTemplateColumns: { default: compactColumns, [TOOLBAR_MID]: middleColumns },
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
    // The first filter still lines up with the cards' 28px gutter.
    paddingInlineStart: { default: 0, [BOARD_WIDE]: 20 },
  }),
  seekKey: {
    gridArea: 'seek',
    width: 36,
    height: 36,
    display: { default: 'inline-flex', [TOOLBAR_ROOM]: 'none' },
  },
  seekKeyOpen: {
    backgroundColor: tokens.surfaceMuted,
  },
  tabCount: {
    marginInlineStart: 6,
    fontSize: 13,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  groupingList: { height: reviewLayout.controlHeight, padding: 3 },
  groupingKey: { height: 30, paddingInline: 12, fontSize: 13.5 },
  unitFilter: {
    display: { default: 'none', [TOOLBAR_ROOM]: 'block' },
    gridColumn: { default: '1 / -1', [TOOLBAR_ROOM]: 'auto' },
    flex: '0 1 9rem',
    minWidth: 0,
    marginInlineStart: { default: 0, [BOARD_WIDE]: 'auto' },
  },
  unitFilterShown: { display: 'block' },
  searchSeat: {
    gridArea: 'search',
    position: 'relative',
    display: { default: 'none', [TOOLBAR_ROOM]: 'block' },
    minWidth: 0,
  },
  searchShown: { display: 'block' },
  searchIcon: {
    pointerEvents: 'none',
    position: 'absolute',
    top: '50%',
    left: 12,
    width: 14,
    height: 14,
    transform: 'translateY(-50%)',
    color: tokens.mutedForeground,
  },
  searchInput: { height: reviewLayout.controlHeight, width: '100%', paddingLeft: 34 },
  // ---- how much is waiting, in the band ----
  roomTabs: { display: 'flex', width: 'fit-content', marginBlockStart: 10 },
  standing: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
    fontVariantNumeric: 'tabular-nums',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  standingPart: { display: 'inline-flex', alignItems: 'center', gap: 10 },
  // a phone's line wraps, and a rule carried to the start of the next line
  // separates nothing; there the gap alone parts them
  standingRule: {
    display: { default: null, [breakpoints.phone]: 'none' },
    width: 1,
    height: 12,
    flexShrink: 0,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 14%, transparent)`,
  },
  standingBones: { height: 14, width: 200, maxWidth: '100%', marginBlock: 3 },
  // ---- a quiet day, said in full ----
  emptyIcon: {
    width: 20,
    height: 20,
  },
})

/** opens a filing from the queue, remembering where in the queue it was opened from */
function useOpenRow(batchId: string) {
  const navigate = usePageNavigate()
  const location = useLocation()
  return (row: Pick<InboxItemDto, 'instanceId'>, run: string) => {
    rememberQueuePlace(batchId, location.search)
    const request = queueRequestOf(queuePlaceOf(new URLSearchParams(location.search)))
    if (!validQueueFilters(request)) return
    const { search, unitId, mark } = request
    const scoped = writeRunScope({
      ...readRunScope(run),
      filters: {
        ...(search === undefined ? {} : { search }),
        ...(unitId === undefined ? {} : { unitId }),
        ...(mark === undefined ? {} : { mark }),
      },
    })
    navigate('assessment/review-instance', {
      params: { batchId, instanceId: row.instanceId },
      search: scoped === '' ? {} : { run: scoped },
    })
  }
}

export default function ReviewInboxPage() {
  const { batchId } = usePageRouteParams('batchId')
  const query = useApiQuery(assessmentApi)
  const [view] = usePageQueryState('view', 'item')
  const update = usePageQueryUpdate()
  const activeView = viewOf(view)
  // the batch the screen below reads, from the same cache: only somebody who
  // reviews here is asked about a queue
  const standing = useQuery({
    ...query.assessment.getBatch.queryOptions({ params: { batchId } }),
    staleTime: 30_000,
  })
  const reviewing = standing.data?.batch.capabilities.review === true
  const queue = useQueue(batchId, reviewing)
  const open = useOpenRow(batchId)
  const first = queue.start?.filteredFirstId
  const pending = queue.summary?.queueTotal ?? 0
  const filtered = queue.start?.filteredTotal ?? 0
  return (
    <BatchScreen
      size="wide"
      flushFoot={reviewing}
      title={m.review_tab()}
      summary={reviewing ? <QueueStanding queue={queue} /> : undefined}
      actions={
        reviewing && first != null ? (
          <ReviewActions
            count={filtered}
            disabled={!queue.startCurrent}
            onStart={() => open({ instanceId: first }, '')}
          />
        ) : undefined
      }
      bannerFooter={
        reviewing ? (
          <Tabs
            value={activeView === 'asked' ? 'asked' : 'queue'}
            onValueChange={(next) =>
              update({ view: next === 'asked' ? 'asked' : '', page: '', groupPage: '' })
            }
          >
            <TabsList xstyle={styles.roomTabs}>
              <TabsTrigger value="queue">
                {m.review_queueTab()}
                {pending > 0 && <span {...stylex.props(styles.tabCount)}>{pending}</span>}
              </TabsTrigger>
              <TabsTrigger value="asked">
                {m.review_awaitingTab()}
                {queue.awaiting > 0 && (
                  <span {...stylex.props(styles.tabCount)}>{queue.awaiting}</span>
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        ) : undefined
      }
    >
      {(batch) =>
        batch.capabilities.review ? (
          <QueueBody batchId={batch.id} view={activeView} queue={queue} onOpen={open} />
        ) : (
          <QueueEmpty
            state="no-standing"
            icon={<ShieldIcon aria-hidden className={stylex.props(styles.emptyIcon).className} />}
            title={m.review_noRoleTitle()}
            body={m.review_noStandingHint()}
          />
        )
      }
    </BatchScreen>
  )
}

/**
 * How much is waiting, how much this reader moved today, and how much is out
 * with somebody else - beside the action, or under the title where space
 * is tight. Only show the last count when there is any material awaited.
 */
function QueueStanding({ queue }: { queue: Queue }) {
  if (queue.invalid) return null
  if (queue.summary === undefined) {
    return queue.inbox.isPending ? (
      <Skeleton className={stylex.props(styles.standingBones).className} />
    ) : null
  }
  const pending = queue.summary.queueTotal
  const today = queue.summary.handledToday
  const parts: ReactNode[] = [
    m.review_groupCount({ count: pending }),
    m.review_standingToday({ count: today }),
    ...(queue.awaiting > 0 ? [m.review_standingAwaiting({ count: queue.awaiting })] : []),
  ]
  return (
    <span
      data-testid="review-stats"
      data-pending={pending}
      data-today={today}
      data-awaiting={queue.awaiting}
      {...stylex.props(styles.standing)}
    >
      {parts.map((part, index) => (
        <span key={index} {...stylex.props(styles.standingPart)}>
          {index > 0 && <span aria-hidden {...stylex.props(styles.standingRule)} />}
          <span>{part}</span>
        </span>
      ))}
    </span>
  )
}

function QueueBody({
  batchId,
  view,
  queue,
  onOpen,
}: {
  batchId: string
  view: View
  queue: Queue
  onOpen: (row: Pick<InboxItemDto, 'instanceId'>, run: string) => void
}) {
  const loadFailure = useLoadFailure()
  const location = useLocation()
  const update = usePageQueryUpdate()
  useDraftSweep()
  const [unitFilter] = usePageQueryState('unit')
  const [markRaw] = usePageQueryState('mark')
  const [search] = usePageQueryState('q')
  const [pageRaw] = usePageQueryState('page')
  const page = pageNumberOf(pageRaw)
  // the phone's search input stands behind its key; a search already typed
  // (arriving via the address) keeps the input on show
  const [seeking, setSeeking] = useState(search !== '')

  // the way back to the queue finds it where it was left
  useEffect(() => {
    rememberQueuePlace(batchId, location.search)
  }, [batchId, location.search])

  /** any narrowing of the queue starts it again from its first page */
  const narrow = (changes: Record<string, string>, history: 'replace' | 'push' = 'replace') =>
    update({ ...changes, page: '', groupPage: '' }, { history })

  // picking a group is a step the back key steps out of
  const pick = (key: 'item' | 'person' | 'day', value: string) => narrow({ [key]: value }, 'push')

  const data = queue.inbox.data
  // one for the index and one for the select that stands in for it: a select
  // forgets what was typed as it closes, and the index keeps it
  const indexFind = useGroupFind(batchId, queue.request, data)
  const scopeFind = useGroupFind(batchId, queue.request, data)
  const summary = queue.summary
  const unitOptions = (summary?.unitOptions ?? []).map(({ id, name }) => [id, name] as const)
  const scopeReady = data !== undefined && data.queueTotal > 0
  const scopeLoading = queue.inbox.isPending && (summary?.queueTotal ?? 0) > 0
  const hasScope = scopeReady || scopeLoading
  const hasUnits = unitOptions.length > 0
  const compactColumns = hasScope ? FILTER_TWO : FILTER_ONE
  const middleColumns = hasUnits ? (hasScope ? FILTER_THREE : FILTER_TWO) : compactColumns
  const onGroupPage = (next: number) =>
    update({ groupPage: String(next), item: '', person: '', day: '', page: '' })
  useEffect(() => {
    if (data === undefined || queue.inbox.isPlaceholderData || queue.invalid || view === 'asked')
      return
    const corrected: Record<string, string> = {}
    if (page !== data.page) corrected.page = data.page === 1 ? '' : String(data.page)
    if (Object.keys(corrected).length > 0) update(corrected)
  }, [data, queue.inbox.isPlaceholderData, queue.invalid, page, view, update])
  const onPage = (next: number) => update({ page: next === 1 ? '' : String(next) })
  const searchInput = useRef<HTMLInputElement>(null)
  const focusSearch = useRef(false)
  useEffect(() => {
    if (!seeking || !focusSearch.current) return
    focusSearch.current = false
    searchInput.current?.focus()
  }, [seeking])
  const showFilters = view !== 'asked'
  const { resetSearch, ...searchField } = useReviewSearch(search, showFilters, update)
  const toolbarMarker = useRef<HTMLSpanElement>(null)
  const resultsFade = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!showFilters) return
    const marker = toolbarMarker.current
    const fade = resultsFade.current
    const root = marker?.closest('main')
    if (marker == null || root == null || fade == null) return
    let frame = 0
    let previous = 0
    // Read the distance past the sticky point, not the time since it stuck.
    // Paint only the fade; scrolling never rerenders the queue.
    const paint = () => {
      frame = 0
      if (fade.offsetParent === null) return
      const distance = root.getBoundingClientRect().top - marker.getBoundingClientRect().bottom
      const progress = Math.max(0, Math.min(1, distance / FADE_SCROLL_DISTANCE))
      if (progress === previous) return
      previous = progress
      fade.style.setProperty('--review-fade-progress', String(progress))
    }
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(paint)
    }
    schedule()
    root.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      root.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      cancelAnimationFrame(frame)
      fade.style.removeProperty('--review-fade-progress')
    }
  }, [showFilters])

  return (
    <div {...stylex.props(styles.queue)}>
      <span ref={toolbarMarker} aria-hidden {...stylex.props(styles.toolbarMarker)} />
      {showFilters && (
        <div
          data-testid="review-filters"
          {...stylex.props(
            styles.controls(
              seeking
                ? '"grouping seek" "filters filters" "search search"'
                : '"grouping seek" "filters filters"',
            ),
            styles.pinnedControls,
          )}
        >
          <span aria-hidden {...stylex.props(styles.toolbarScrim)}>
            <span {...stylex.props(styles.toolbarFade)}>
              <span {...stylex.props(styles.fadeEdge)} />
              <span
                ref={resultsFade}
                data-slot="review-results-fade"
                {...stylex.props(styles.fadeEdge, styles.resultsFadeEdge)}
              />
            </span>
          </span>
          <Tabs
            variant="segmented"
            value={view}
            onValueChange={(next) =>
              update({
                view: next === 'item' ? '' : next,
                page: '',
                groupPage: '',
                item: '',
                person: '',
                day: '',
              })
            }
            xstyle={styles.viewsField}
          >
            <TabsList xstyle={styles.groupingList}>
              <TabsTrigger value="item" xstyle={styles.groupingKey}>
                {m.review_tabByItem()}
              </TabsTrigger>
              <TabsTrigger value="person" xstyle={styles.groupingKey}>
                {m.review_tabByPerson()}
              </TabsTrigger>
              <TabsTrigger value="time" xstyle={styles.groupingKey}>
                {m.review_tabByTime()}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Button
            variant="outline"
            size="icon"
            className={stylex.props(styles.seekKey, seeking && styles.seekKeyOpen).className}
            aria-expanded={seeking}
            aria-controls="review-queue-search"
            onClick={() => {
              focusSearch.current = !seeking
              setSeeking(!seeking)
            }}
          >
            <SearchIcon aria-hidden />
            <VisuallyHidden>{m.review_searchPlaceholder()}</VisuallyHidden>
          </Button>
          {summary !== undefined && (
            <div {...stylex.props(styles.filters(compactColumns, middleColumns))}>
              {scopeReady ? (
                <QueueScope
                  grouping={view}
                  data={data}
                  find={scopeFind}
                  loadingSelection={queue.loadingSelection}
                  onPick={(key) => pick(groupKey(view), key)}
                />
              ) : scopeLoading ? (
                <QueueScopeSkeleton />
              ) : null}
              <StatusFilter
                value={markOf(markRaw) ?? ALL}
                counts={summary.marks}
                onChange={(next) => narrow({ mark: next === ALL ? '' : next })}
              />
              {hasUnits && (
                <div
                  {...stylex.props(
                    styles.unitFilter,
                    (seeking || unitFilter !== '') && styles.unitFilterShown,
                  )}
                >
                  <Filter
                    label={m.review_filterAllUnits()}
                    value={unitFilter}
                    options={unitOptions}
                    onChange={(next) => narrow({ unit: next })}
                  />
                </div>
              )}
            </div>
          )}
          <div {...stylex.props(styles.searchSeat, seeking && styles.searchShown)}>
            <SearchIcon aria-hidden className={stylex.props(styles.searchIcon).className} />
            <Input
              id="review-queue-search"
              ref={searchInput}
              name="review-search"
              maxLength={200}
              aria-label={m.review_searchPlaceholder()}
              className={stylex.props(styles.searchInput).className}
              placeholder={m.review_searchPlaceholder()}
              onFocus={() => setSeeking(true)}
              {...searchField}
            />
          </div>
        </div>
      )}

      {/* the awaiting view is its own room; the queue's empty states are
            about the queue alone, so all-done gets its whole screen back */}
      {view === 'asked' ? (
        <AwaitingSection batchId={batchId} page={page} onPage={onPage} />
      ) : queue.invalid ? (
        <QueueEmpty
          state="invalid-filters"
          icon={<SearchXIcon aria-hidden className={stylex.props(styles.emptyIcon).className} />}
          title={m.review_invalidFilters()}
          action={
            <Button
              variant="outline"
              onClick={() => narrow({ item: '', person: '', day: '', unit: '', mark: '', q: '' })}
            >
              {m.review_matchesClear()}
            </Button>
          }
        />
      ) : (
        <AsyncSection
          pending={queue.inbox.isPending}
          error={
            data === undefined && queue.inbox.error
              ? loadFailure.of(queue.inbox.error, { missing: [BATCH_NOT_FOUND] })
              : null
          }
          retrying={queue.inbox.isFetching}
          framed
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void queue.inbox.refetch()}
          skeleton={
            <QueueSkeleton grouping={view} scoped={queue.scoped} total={summary?.queueTotal} />
          }
          xstyle={styles.fill}
        >
          {data?.queueTotal === 0 ? (
            // a phase that keeps judging shut empties the queue however much
            // is waiting, and nothing will arrive until it opens: that is not
            // a quiet day, and promising new work would be wrong
            data.judging === false ? (
              <QueueEmpty
                state="closed"
                icon={<LockIcon aria-hidden className={stylex.props(styles.emptyIcon).className} />}
                title={m.review_closedTitle()}
                body={m.review_closedBody()}
              />
            ) : // two different quiet days: everything handled, or nothing has
            // arrived yet. The counter is what tells them apart
            data.handledToday > 0 ? (
              <QueueEmpty
                state="done"
                tone="ok"
                icon={
                  <CheckIcon aria-hidden className={stylex.props(styles.emptyIcon).className} />
                }
                title={m.review_allDoneTitle()}
                body={
                  queue.awaiting > 0
                    ? m.review_allDoneAwaiting({
                        count: data.handledToday,
                        awaiting: queue.awaiting,
                      })
                    : m.review_allDoneBody({ count: data.handledToday })
                }
                hint={m.review_allDoneHint()}
              />
            ) : (
              <QueueEmpty
                state="nothing"
                icon={
                  <InboxIcon aria-hidden className={stylex.props(styles.emptyIcon).className} />
                }
                title={m.review_nothingTitle()}
                body={m.review_nothingBody()}
              />
            )
          ) : data !== undefined ? (
            <QueueBoard
              grouping={view}
              data={data}
              find={indexFind}
              loadingSelection={queue.loadingSelection}
              fetching={queue.inbox.isFetching}
              onPick={(key) => pick(groupKey(view), key)}
              onPage={onPage}
              onGroupPage={onGroupPage}
              onOpen={onOpen}
              empty={
                <QueueEmpty
                  state="no-matches"
                  icon={
                    <SearchXIcon aria-hidden className={stylex.props(styles.emptyIcon).className} />
                  }
                  title={m.review_matchesNone()}
                  body={m.review_matchesHint()}
                  action={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        resetSearch()
                        narrow({ mark: '', unit: '', q: '' })
                      }}
                    >
                      {m.review_matchesClear()}
                    </Button>
                  }
                />
              }
            />
          ) : null}
        </AsyncSection>
      )}
      <ReviewDock batchId={batchId} />
    </div>
  )
}

const groupKey = (view: 'item' | 'person' | 'time') => (view === 'time' ? 'day' : view)
