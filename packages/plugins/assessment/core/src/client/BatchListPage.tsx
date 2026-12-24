'use client'

import * as stylex from '@stylexjs/stylex'
import { keepPreviousData } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { pageNumber } from '@qualy/api-kit/schema'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { EasedHeight } from '@qualy/ui/eased-height'
import { PageContainer } from '@qualy/ui/page-container'
import { Pager } from '@qualy/ui/pager'
import { Reveal } from '@qualy/ui/reveal'
import { Spinner } from '@qualy/ui/spinner'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { NewBatchDialog } from './NewBatchForm.tsx'
import { assessmentApi } from './api.ts'
import {
  BATCH_LIST_FRESH_MS,
  batchListRead,
  batchStandingRead,
  batchStatusOf,
  BATCH_LIST_PAGE_SIZE as PAGE_SIZE,
} from './batch-list-reads.ts'
import { BatchTableSkeleton } from './batch-list/BatchTable.tsx'
import { EmptyList } from './batch-list/EmptyList.tsx'
import { Masthead } from './batch-list/Masthead.tsx'
import { RoundCards, RoundTable } from './batch-list/RoundRows.tsx'
import { RunningRounds } from './batch-list/RunningRounds.tsx'
import { SearchBox } from './batch-list/SearchBox.tsx'
import { StatusPills } from './batch-list/StatusPills.tsx'
import { listStyles } from './batch-list/styles.ts'
import { REFRESH_NOTICE_AFTER, useHeld } from './batch-list/use-held.ts'
import { HeroSkeleton, ListSkeleton } from './batch/ListSkeleton.tsx'

// Every batch there is, and the way into one.
//
// The page leads with what is running: one card for the batch under way,
// or one of several with a way to the others. The card asks the server its
// own question - the running batches, whatever the list below is filtered
// or paged to - because a filter narrows the list and the running round
// is not in the list's second page any less. Searching and filtering the
// list leave this separate overview in place. Under it every batch,
// running ones included, as a table
// - the card says what to do, the table says what there is. Opening a
// batch is a link to the batch, not a selection this screen keeps: the
// address names the batch and the section, so it survives a reload and can
// be sent to somebody. Creation happens in a dialog on top of the list.

const styles = stylex.create({
  // the container takes the shell's height and stacks; the page inside it
  // is what arrives, and grows to fill it
  column: {
    display: 'flex',
    flexDirection: 'column',
  },
  page: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    gap: {
      default: 24,
      [breakpoints.phone]: 16,
    },
  },
  // Kept whether or not anything is in it: a spinner that took its room
  // only while it showed moved the pills and the search every time a
  // filter was asked for.
  refreshSeat: {
    display: 'inline-flex',
    width: 16,
    height: 16,
    flexShrink: 0,
  },
  // a filter changes the question and the answer replaces the old one in
  // place, which is what keeping the previous data is for; nothing here
  // dims meanwhile - a dimming that a fast answer cut short read as a flash
  results: {
    display: 'flex',
    flexDirection: 'column',
    gap: {
      default: 28,
      [breakpoints.phone]: 20,
    },
  },
  runningOverflow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    color: tokens.mutedForeground,
    fontSize: 13,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  listHead: {
    display: 'flex',
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    alignItems: { default: 'center', [breakpoints.phone]: 'stretch' },
    gap: { default: 16, [breakpoints.phone]: 8 },
  },
  listHeadLine: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 12,
  },
  // the list's name only from a tablet up, where nothing else tells the
  // list from the page
  listHeadLineAside: { display: { default: 'flex', [breakpoints.phone]: 'none' } },
  listLabel: {
    fontSize: 13,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  // One line whatever the width: on a phone the pills scroll sideways
  // rather than stacking under each other, and the track runs to both
  // edges of the screen - a row that scrolls should look like it carries
  // on, and a pill stopped by a gutter looks like a pill drawn wrong.
  pillScroller: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    width: {
      default: null,
      [breakpoints.phone]: 'auto',
    },
    overflowX: {
      default: null,
      [breakpoints.phone]: 'auto',
    },
    marginInline: { default: null, [breakpoints.phone]: `calc(${layout.pageGutter} * -1)` },
    paddingInline: { default: null, [breakpoints.phone]: layout.pageGutter },
    scrollbarWidth: { default: null, [breakpoints.phone]: 'none' },
    '::-webkit-scrollbar': { display: { default: null, [breakpoints.phone]: 'none' } },
  },
  // a phone's list with nothing in it stands on the page, not on a sheet
  // (the sheet's own values restated: a later style's property replaces the
  // earlier one whole, conditions and all)
  sheetBarePhone: {
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: 'transparent' },
    boxShadow: { default: tokens.elevation1, [breakpoints.phone]: 'none' },
    overflow: { default: 'hidden', [breakpoints.phone]: 'visible' },
  },
  pagerRow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
    paddingBlock: 10,
    paddingInline: 20,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
})

export default function BatchListPage() {
  const query = useApiQuery(assessmentApi)
  const failure = useLoadFailure()
  const navigate = usePageNavigate()
  const [creating, setCreating] = useState(false)
  const [searchParam] = usePageQueryState('q')
  const [statusParam] = usePageQueryState('status')
  const [pageParam, setPageParam] = usePageQueryState('page')
  const write = usePageQueryUpdate()
  const [search, setSearch] = useState(searchParam)
  const [seenSearch, setSeenSearch] = useState(searchParam)
  // Same-page navigation can change the URL without remounting this input.
  if (seenSearch !== searchParam) {
    setSeenSearch(searchParam)
    setSearch(searchParam)
  }
  const statusFilter = batchStatusOf(statusParam)
  const currentPage = pageNumber(pageParam)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() !== searchParam) write({ q: search.trim(), page: '' })
    }, 300)
    return () => clearTimeout(timer)
  }, [search, searchParam, write])

  const batches = useQuery({
    ...query.assessment.listBatches.queryOptions(
      batchListRead(searchParam, statusFilter, currentPage),
    ),
    staleTime: BATCH_LIST_FRESH_MS,
    // switching a filter re-keys the query; without a carried answer the
    // capabilities blink to false and the draft button jumps out from
    // under the pointer that is about to press it
    placeholderData: keepPreviousData,
  })

  // What this reader has to do in the rounds under way, and which rounds are
  // truly under way, for the card above the paged list. The server owns that
  // clock-authoritative cross-round projection; the browser does not exhaust
  // list pages to reconstruct it.
  // Polled on the same beat as the review rail's badge - the queue it
  // counts is the one that badge counts.
  const agendas = useQuery({
    // The server includes every running card and its standing independently
    // of the paged list. Filter changes must not re-key this query.
    ...query.assessment.listMyStanding.queryOptions(batchStandingRead),
    staleTime: BATCH_LIST_FRESH_MS,
    refetchInterval: 30_000,
  })
  const running = agendas.data?.running.items ?? []

  // said by the server, not guessed here: a control the api would refuse is
  // not drawn, and this reader's own list is still theirs to read
  const canCreate = batches.data?.capabilities.create ?? false
  const rows = batches.data?.items ?? []
  const total = batches.data?.total ?? 0
  const actualPage = batches.data?.page ?? currentPage
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  // the list is being asked again - a filter, a search, a page - and the
  // answer is slow enough to be worth saying so
  const refreshing = useHeld(batches.isFetching && !batches.isPending, REFRESH_NOTICE_AFTER)
  // the list's name tells it apart from the cards above it; a phone with no
  // card above has nothing to tell it from, and the page's own title
  // already says what it lists
  const labelledEverywhere = agendas.isPending || running.length > 0

  return (
    <PageContainer xstyle={styles.column}>
      <Reveal className={stylex.props(styles.page).className}>
        <Masthead
          search={search}
          onSearch={setSearch}
          onCreate={canCreate ? () => setCreating(true) : undefined}
        />

        {/* The card stands apart from the list's own loading: it answers
            its own questions, and a card that came and went with the list
            would move the list twice. */}
        <div {...stylex.props(styles.results)}>
          {/* the loading card and the card are each as tall as they come to;
              the list under them slides by the difference */}
          <EasedHeight testId="batch-hero-region">
            <AsyncSection
              // the card's question is open until the running rounds are
              // known, and so is this reader's part in them, which the card
              // draws too; its room is kept meanwhile, so neither answer
              // pushes the list down
              pending={agendas.isPending}
              error={
                agendas.isError && !(batches.isError && batches.data === undefined)
                  ? failure.of(agendas.error)
                  : null
              }
              framed
              retrying={agendas.isFetching}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void agendas.refetch()}
              skeleton={<HeroSkeleton />}
            >
              <RunningRounds running={running} agendas={agendas.data?.items ?? []} />
            </AsyncSection>
          </EasedHeight>

          {agendas.data?.running.hasMore === true && (
            <div data-testid="running-overflow" {...stylex.props(styles.runningOverflow)}>
              <span>{m.batch_runningMore()}</span>
              <Button
                variant="link"
                size="sm"
                onClick={() => {
                  setSearch('')
                  write({ q: '', status: 'active', page: '' })
                }}
              >
                {m.batch_runningShowAll()}
              </Button>
            </div>
          )}

          <AsyncSection
            pending={batches.isPending}
            // a list already on the page stays through a later look that failed
            error={batches.isError && batches.data === undefined ? failure.of(batches.error) : null}
            framed
            retrying={batches.isFetching}
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => {
              void batches.refetch()
              // When both page questions failed together, the list owns the
              // single visible retry. Recover its suppressed hero failure in
              // the same action so it does not surface only after the list.
              if (agendas.isError) void agendas.refetch()
            }}
            skeleton={
              <ListSkeleton labelled={labelledEverywhere} desktop={<BatchTableSkeleton />} />
            }
          >
            <section
              data-testid="batch-list"
              tabIndex={-1}
              aria-label={m.batch_title()}
              {...stylex.props(styles.list)}
            >
              {/* the list has a name of its own because the cards above it
                  are batches too: without it the pills read as filtering
                  the whole page. A refresh that runs long is said just
                  after the pills, since it is their question being asked */}
              <div {...stylex.props(styles.listHead)}>
                <div
                  {...stylex.props(
                    styles.listHeadLine,
                    !labelledEverywhere && styles.listHeadLineAside,
                  )}
                >
                  <span {...stylex.props(styles.listLabel)}>{m.batch_all()}</span>
                </div>
                <div {...stylex.props(styles.pillScroller)}>
                  <StatusPills
                    value={statusFilter}
                    counts={batches.data?.statusCounts}
                    drafts={canCreate}
                    onChange={(value) => write({ status: value === 'all' ? '' : value, page: '' })}
                  />
                  <span data-testid="batch-refreshing" {...stylex.props(styles.refreshSeat)}>
                    {refreshing && <Spinner aria-label={commonMessages.state_loading()} />}
                  </span>
                </div>
                <AtWidth from={768}>
                  <SearchBox value={search} onChange={setSearch} />
                </AtWidth>
              </div>

              <div {...stylex.props(listStyles.sheet, rows.length === 0 && styles.sheetBarePhone)}>
                {rows.length === 0 ? (
                  <EmptyList
                    why={
                      searchParam !== '' ? 'search' : statusFilter !== 'all' ? 'filtered' : 'none'
                    }
                  />
                ) : (
                  <>
                    <AtWidth below={768}>
                      <RoundCards rows={rows} />
                    </AtWidth>
                    <AtWidth from={768}>
                      <RoundTable rows={rows} />
                    </AtWidth>
                  </>
                )}
                {/* the foot exists only when there is somewhere to page to:
                    how many there are is on the pills already */}
                {pageCount > 1 && (
                  <div {...stylex.props(styles.pagerRow)}>
                    <Pager
                      testId="batch-pager"
                      label={m.batch_title()}
                      previousLabel={m.action_previousPage()}
                      nextLabel={m.action_nextPage()}
                      page={actualPage}
                      pageSize={PAGE_SIZE}
                      total={total}
                      compactBelow={768}
                      disabled={batches.isFetching}
                      summary={m.batch_pageOfTotal({ page: actualPage, pages: pageCount })}
                      onPage={(next) => {
                        const list = document.querySelector<HTMLElement>(
                          '[data-testid="batch-list"]',
                        )
                        list?.focus({ preventScroll: true })
                        list?.scrollIntoView({ block: 'start' })
                        setPageParam(next === 1 ? '' : String(next))
                      }}
                    />
                  </div>
                )}
              </div>
            </section>
          </AsyncSection>
        </div>

        <NewBatchDialog
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={(batchId) => {
            setCreating(false)
            navigate('assessment/batch', { params: { batchId } })
          }}
        />
      </Reveal>
    </PageContainer>
  )
}
