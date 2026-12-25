import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLoadFailure, usePageNavigate } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioFoot, FolioHead, FolioSheet } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { orderOf } from '../../../claims-table/columns.ts'
import { pathOf } from '../../claims/model.ts'
import { ClaimsTable } from '../../table/ClaimsTable.tsx'
import { FieldsMenu, UnitsMenu } from '../../table/TableMenus.tsx'
import { isNarrowed } from '../../table/place.ts'
import { useColumnWords } from '../../table/use-column-words.ts'
import { useTablePlace } from '../../table/use-place.ts'
import { useNow } from '../../batch/use-now.ts'
import { BeginKey } from './BeginKey.tsx'
import { useDeskGo } from './use-desk-go.ts'
import { FindField } from './FindField.tsx'
import { NothingHere } from './NothingHere.tsx'
import { ROWS } from './reads.ts'
import { runFrom } from './run.ts'
import { SortKeys, SortStrip } from './SortBar.tsx'
import type { ReviewDesk } from './use-desk.ts'
import { useWaitingTable } from './use-waiting-table.tsx'
import { useReviewWindow, useShutWords, useWindowNote } from './window.ts'
import * as m from '#messages'

// What waits for the reader: everything, or one question's claims with the
// question's own fields as columns. Begun from here, a run goes through
// exactly the claims that are listed, in the order they stand in.

const styles = stylex.create({
  // the table's own first column keeps the sheet's margin, so it may go by under it
  body: { overflowX: 'auto' },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 4,
    marginBlockStart: 12,
    minHeight: 34,
  },
  grow: { flexGrow: 1 },
  narrowed: { fontSize: 13, color: tokens.surfaceMutedForeground },
  many: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  clear: {
    height: 28,
    marginInlineEnd: 4,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  strip: { marginBlockStart: 8, marginBlockEnd: 16 },
  fill: { flexGrow: 1 },
})

export function WaitingSheet({ work }: { work: ReviewDesk }) {
  const { place, queue, batch } = work
  const go = useDeskGo()
  const now = useNow()
  const navigate = usePageNavigate()
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords()
  const window = useReviewWindow(batch.id)
  const note = useWindowNote(window, now)
  const shut = useShutWords(window)
  const item = work.items.find((one) => one.id === place.itemId)
  const page = queue.data
  const run = runFrom(work.read, place.itemId)
  const table = useWaitingTable({ work, words, run, now })
  const order = useMemo(
    () =>
      orderOf(
        place.table.sort === null
          ? undefined
          : `${place.table.sort.down ? '-' : ''}${place.table.sort.column}`,
        new Set(table.columns.map(({ key }) => key)),
        { column: 'waited', down: true },
      ),
    [place.table.sort, table.columns],
  )
  const judging = work.desk.data?.judging !== false
  const narrowed = isNarrowed(place.table)
  const total = page?.total ?? 0
  // nothing at all, whatever it is narrowed to: there is no table to narrow
  const bare = page !== undefined && total === 0 && !narrowed
  const title = item?.title ?? (place.itemId === null ? m.queue_waiting() : m.queue_question())
  const crumb = item === undefined ? [] : pathOf(item, work.groups)
  const today = work.desk.data?.judgedToday ?? 0
  return (
    <FolioSheet label={title}>
      <FolioHead
        page={m.review_tab()}
        title={title}
        {...(crumb.length === 0 ? {} : { crumb: crumb.join(' / ') })}
        {...(note === undefined || !judging ? {} : { note })}
        contentsLabel={m.queue_contents()}
        ruled
        tools={
          <>
            <FindField
              label={m.queue_find()}
              placeholder={m.queue_findHint()}
              sought={place.table.search}
              onSeek={(search) => moves.go({ search })}
            />
            <BeginKey work={work} run={run} />
          </>
        }
      >
        {!judging ? null : (
          <>
            <div {...stylex.props(styles.line)}>
              <SortKeys
                parts={table.sorts(place.itemId === null && !narrowed ? today : 0)}
                chosen={table.sortsChosen}
                onToday={() => go('done', null, { when: 'today' })}
                onToggle={(sort) => moves.toggle('round', sort)}
              />
              <span {...stylex.props(styles.grow)} />
              {narrowed && (
                <>
                  <span role="status" data-testid="narrowed" {...stylex.props(styles.narrowed)}>
                    {m.queue_narrowed()}{' '}
                    <span {...stylex.props(styles.many)}>{words.count(total)}</span>{' '}
                    {m.queue_narrowedUnit()}
                  </span>
                  <Button
                    variant="ghost"
                    onClick={moves.clearAll}
                    className={stylex.props(styles.clear).className}
                  >
                    {m.queue_clear()}
                  </Button>
                </>
              )}
              {page !== undefined && !bare && (
                <UnitsMenu
                  units={page.units}
                  chosen={place.table.unitId}
                  all={page.units.reduce((sum, unit) => sum + unit.many, 0)}
                  words={words}
                  onChoose={(unitId) => moves.go({ unitId })}
                />
              )}
              {page !== undefined && !bare && page.fields.length > 0 && (
                <FieldsMenu
                  columns={table.all}
                  shown={table.shown}
                  onShow={(fields) => moves.go({ fields, page: place.table.page })}
                />
              )}
            </div>
            <div {...stylex.props(styles.strip)}>
              <SortStrip
                parts={table.sorts(place.itemId === null && !narrowed ? today : 0)}
                chosen={table.sortsChosen}
              />
            </div>
          </>
        )}
      </FolioHead>
      <FolioBody xstyle={styles.body} data-testid="desk-body">
        <AsyncSection
          pending={queue.isPending && !queue.isError}
          error={queue.isError && page === undefined ? failures.of(queue.error) : null}
          retrying={queue.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void queue.refetch()}
          xstyle={styles.fill}
        >
          {!judging ? (
            <NothingHere state="shut" title={m.queue_shut()} says={shut} />
          ) : bare ? (
            <NothingHere
              state="clear"
              title={(place.itemId === null ? m.queue_clearAll : m.queue_clearOne)()}
              says={m.queue_clearSays()}
            />
          ) : (
            page !== undefined && (
              <>
                <ClaimsTable
                  label={title}
                  columns={table.columns}
                  facts={page.facts}
                  people={page.people}
                  order={order}
                  moves={moves}
                  words={words}
                  rows={page.items}
                  rowKey={(row) => row.instanceId}
                  cell={table.cell}
                  stale={queue.isPlaceholderData}
                  onOpen={(row) =>
                    navigate('assessment/review-instance', {
                      params: { batchId: batch.id, instanceId: row.instanceId },
                      search: run === '' ? {} : { run },
                    })
                  }
                  onHide={(column) =>
                    moves.go({
                      fields: table.shown.filter((key) => key !== column.key),
                      page: place.table.page,
                    })
                  }
                />
                {total === 0 && (
                  <NothingHere
                    state="narrowed"
                    title={m.queue_noMatch()}
                    says={m.queue_noMatchSays()}
                  >
                    <Button variant="outline" onClick={moves.clearAll}>
                      {m.queue_clear()}
                    </Button>
                  </NothingHere>
                )}
              </>
            )
          )}
        </AsyncSection>
      </FolioBody>
      {page !== undefined && total > 0 && judging && (
        <FolioFoot label={m.queue_pages()}>
          <Pager
            page={page.page}
            pageSize={ROWS}
            total={total}
            label={m.queue_pages()}
            summary={m.queue_shown({
              from: (page.page - 1) * ROWS + 1,
              to: Math.min(total, page.page * ROWS),
              total,
            })}
            onPage={(next) => moves.go({ page: next })}
          />
        </FolioFoot>
      )}
    </FolioSheet>
  )
}
