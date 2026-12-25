import * as stylex from '@stylexjs/stylex'
import { PageLink, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioSheet } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useNow } from '../../batch/use-now.ts'
import { ClaimName } from '../../claims/ClaimName.tsx'
import { ClaimRing } from '../../claims/ClaimRing.tsx'
import { spanWord } from '../../claims/words.ts'
import { UnitsMenu } from '../../table/TableMenus.tsx'
import { PartKeys, PartStrip } from '../../table/PartBar.tsx'
import { isNarrowed } from '../../table/place.ts'
import { useColumnWords } from '../../table/use-column-words.ts'
import { useTablePlace } from '../../table/use-place.ts'
import { ActFilters, ActsList } from './ActsSheet.tsx'
import { AskedList, AskedPages, DeadlineStrip } from './AskedSheet.tsx'
import { BeginKey } from './BeginKey.tsx'
import { useDeskGo } from './use-desk-go.ts'
import { FindField } from './FindField.tsx'
import { NothingHere } from './NothingHere.tsx'
import { type DeskView, ROWS } from './reads.ts'
import { runFrom } from './run.ts'
import { SORT_WORD } from './sorts.ts'
import type { AskedDto, ReviewDesk } from './use-desk.ts'
import { useWaitingTable } from './use-waiting-table.tsx'
import { useReviewWindow, useShutWords, useWindowNote } from './window.ts'
import * as m from '#messages'

// The same work in the hand: the three lists as three faces of one page, the
// questions along the top of the first of them, and each claim a line to put
// a thumb on.

const styles = stylex.create({
  room: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', paddingBlockEnd: 24 },
  head: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 12,
    paddingBlockStart: 16,
    paddingInline: layout.pageGutter,
  },
  title: {
    minWidth: 0,
    margin: 0,
    marginInlineEnd: 'auto',
    fontSize: 22,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  pad: { paddingInline: layout.pageGutter },
  faces: { paddingBlockStart: 14, paddingInline: layout.pageGutter },
  faceMany: { marginInlineStart: 5, fontWeight: 400, color: tokens.mutedForeground },
  tools: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: 14,
    paddingInline: layout.pageGutter,
  },
  scopes: {
    display: 'flex',
    gap: 8,
    paddingBlockStart: 12,
    paddingInline: layout.pageGutter,
    overflowX: 'auto',
    scrollbarWidth: 'none',
  },
  scope: {
    flexShrink: 0,
    height: 40,
    paddingInline: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    fontSize: 14,
    whiteSpace: 'nowrap',
    color: tokens.foreground,
    backgroundColor: tokens.surface,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  scopeOn: {
    borderColor: tokens.primary,
    color: tokens.primaryForeground,
    backgroundColor: tokens.primary,
  },
  scopeMany: { marginInlineStart: 6, opacity: 0.68, fontVariantNumeric: 'tabular-nums' },
  strip: { paddingBlockStart: 16 },
  note: {
    margin: 0,
    paddingInline: layout.pageGutter,
    paddingBlockEnd: 8,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 66,
    alignItems: 'center',
    gap: 13,
    paddingBlock: 10,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '23px',
    color: 'inherit',
    textDecorationLine: 'none',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  main: { minWidth: 0, flexGrow: 1 },
  name: { fontWeight: 600 },
  under: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13.5,
    lineHeight: '20px',
  },
  unit: { marginInlineStart: 8, color: tokens.mutedForeground },
  end: { flexShrink: 0, textAlign: 'end', fontSize: 13.5, lineHeight: '20px' },
  quiet: { display: 'block', color: tokens.mutedForeground },
  pages: { paddingBlock: 12, paddingInline: layout.pageGutter },
  fill: { flexGrow: 1 },
})

const FACES: readonly DeskView[] = ['waiting', 'asked', 'done']

function Waiting({ work }: { work: ReviewDesk }) {
  const { place, queue, batch } = work
  const go = useDeskGo()
  const now = useNow()
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords()
  const window = useReviewWindow(batch.id)
  const note = useWindowNote(window, now)
  const shut = useShutWords(window)
  const run = runFrom(work.read, place.itemId)
  const table = useWaitingTable({ work, words, run, now })
  const page = queue.data
  const narrowed = isNarrowed(place.table)
  const total = page?.total ?? 0
  const bare = page !== undefined && total === 0 && !narrowed
  if (work.desk.data?.judging === false)
    return <NothingHere state="shut" title={m.queue_shut()} says={shut} />
  const parts = table.sorts(
    place.itemId === null && !narrowed ? (work.desk.data?.judgedToday ?? 0) : 0,
    () => go('done', null, { when: 'today' }),
  )
  const scopes = (work.desk.data?.items ?? [])
    .filter(({ itemId, waiting }) => waiting > 0 || itemId === place.itemId)
    .flatMap(({ itemId, waiting }) => {
      const item = work.items.find((one) => one.id === itemId)
      return item === undefined ? [] : [{ id: itemId, name: item.title, many: waiting }]
    })
  return (
    <>
      <div {...stylex.props(styles.tools)}>
        <FindField
          label={m.queue_find()}
          placeholder={m.queue_findHint()}
          sought={place.table.search}
          onSeek={(search) => moves.go({ search })}
        />
        {page !== undefined && !bare && (
          <UnitsMenu
            units={page.units}
            chosen={place.table.unitId}
            all={page.units.reduce((sum, unit) => sum + unit.many, 0)}
            words={words}
            onChoose={(unitId) => moves.go({ unitId })}
          />
        )}
      </div>
      {scopes.length > 1 && (
        <div role="group" aria-label={m.queue_item()} {...stylex.props(styles.scopes)}>
          {[
            { id: null, name: m.queue_everyItem(), many: work.desk.data?.waiting ?? 0 },
            ...scopes,
          ].map((scope) => (
            <button
              key={scope.id ?? 'all'}
              type="button"
              aria-pressed={scope.id === place.itemId}
              onClick={() => go('waiting', scope.id)}
              {...stylex.props(styles.scope, scope.id === place.itemId && styles.scopeOn)}
            >
              {scope.name}
              <span {...stylex.props(styles.scopeMany)}>{words.count(scope.many)}</span>
            </button>
          ))}
        </div>
      )}
      {!bare && (
        <>
          <div {...stylex.props(styles.strip)}>
            <PartStrip parts={parts} chosen={table.sortsChosen} pieces={48} />
          </div>
          <PartKeys
            label={m.queue_bySort()}
            parts={parts}
            chosen={table.sortsChosen}
            onToggle={(sort) => moves.toggle('round', sort)}
          />
        </>
      )}
      {note !== undefined && <p {...stylex.props(styles.note)}>{note}</p>}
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
        {bare ? (
          <NothingHere
            state="clear"
            title={(place.itemId === null ? m.queue_clearAll : m.queue_clearOne)()}
            says={m.queue_clearSays()}
          />
        ) : (
          <div {...stylex.props(styles.list)}>
            {(page?.items ?? []).map((row) => (
              <PageLink
                key={row.instanceId}
                page="assessment/review-instance"
                params={{ batchId: batch.id, instanceId: row.instanceId }}
                search={run === '' ? {} : { run }}
                data-row={row.instanceId}
                {...stylex.props(styles.row)}
              >
                <ClaimRing state="review" course={row} size={22} />
                <span {...stylex.props(styles.main)}>
                  <ClaimName name={row.name} question={row.itemTitle} xstyle={styles.name} />
                  <span {...stylex.props(styles.under)}>
                    {row.participantName}
                    <span {...stylex.props(styles.unit)}>
                      {place.itemId === null && row.name.length > 0 ? row.itemTitle : row.unitName}
                    </span>
                  </span>
                </span>
                <span {...stylex.props(styles.end)}>
                  {row.waitingSince !== null &&
                    spanWord(Math.max(0, now - Date.parse(row.waitingSince)))}
                  <span {...stylex.props(styles.quiet)}>
                    {row.sort === 'first' ? null : SORT_WORD[row.sort]()}
                  </span>
                </span>
              </PageLink>
            ))}
            {page !== undefined && total === 0 && (
              <NothingHere state="narrowed" title={m.queue_noMatch()} says={m.queue_noMatchSays()}>
                <Button variant="outline" size="lg" onClick={moves.clearAll}>
                  {m.queue_clear()}
                </Button>
              </NothingHere>
            )}
          </div>
        )}
        {page !== undefined && total > ROWS && (
          <div {...stylex.props(styles.pages)}>
            <Pager
              page={page.page}
              pageSize={ROWS}
              total={total}
              touch
              label={m.queue_pages()}
              summary={m.queue_shown({
                from: (page.page - 1) * ROWS + 1,
                to: Math.min(total, page.page * ROWS),
                total,
              })}
              onPage={(next) => moves.go({ page: next })}
            />
          </div>
        )}
      </AsyncSection>
    </>
  )
}

export function DeskPhone({
  work,
  onTakeBack,
}: {
  work: ReviewDesk
  onTakeBack: (ask: AskedDto) => void
}) {
  const go = useDeskGo()
  const words = useColumnWords()
  const moves = useTablePlace()
  const { place, desk } = work
  const run = runFrom(work.read, place.itemId)
  const many = { waiting: desk.data?.waiting ?? 0, asked: desk.data?.asked ?? 0, done: 0 }
  const NAMES = { waiting: m.queue_waiting, asked: m.queue_asked, done: m.queue_done }
  return (
    <FolioSheet label={m.review_tab()}>
      <div {...stylex.props(styles.room)}>
        <div {...stylex.props(styles.head)}>
          <h1 {...stylex.props(styles.title)}>{m.review_tab()}</h1>
          <BeginKey work={work} run={run} />
        </div>
        <div {...stylex.props(styles.faces)}>
          <ToggleGroup
            size="touch"
            fill
            aria-label={m.review_tab()}
            value={place.view}
            onValueChange={(next) => go(next as DeskView)}
          >
            {FACES.map((face) => (
              <ToggleGroupItem key={face} value={face}>
                {NAMES[face]()}
                {many[face] > 0 && (
                  <span {...stylex.props(styles.faceMany)}>{words.count(many[face])}</span>
                )}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        {place.view === 'waiting' ? (
          <Waiting work={work} />
        ) : (
          <>
            <div {...stylex.props(styles.tools)}>
              <FindField
                label={(place.view === 'asked' ? m.queue_findAsked : m.queue_findDone)()}
                placeholder={m.queue_findHint()}
                sought={place.table.search}
                onSeek={(search) => moves.go({ search })}
              />
            </div>
            {place.view === 'asked' ? (
              <>
                <div {...stylex.props(styles.pad)}>
                  <DeadlineStrip work={work} pieces={48} />
                </div>
                <div {...stylex.props(styles.list)}>
                  <AskedList work={work} onTakeBack={onTakeBack} />
                </div>
                <AskedPages work={work} />
              </>
            ) : (
              <div {...stylex.props(styles.pad)}>
                <ActFilters work={work} phone />
                <ActsList work={work} />
              </div>
            )}
          </>
        )}
      </div>
    </FolioSheet>
  )
}
