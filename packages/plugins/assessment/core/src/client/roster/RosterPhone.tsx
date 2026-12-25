import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, DownloadIcon, PlusIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioRise, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { Tabs } from '@qualy/ui/tabs'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { points } from '../claims/words.ts'
import { FiltersRise } from '../table/FiltersRise.tsx'
import { Marked } from '../table/Marked.tsx'
import { PartKeys, PartStrip } from '../table/PartBar.tsx'
import { useColumnWords } from '../table/use-column-words.ts'
import { useTablePlace } from '../table/use-place.ts'
import { ChangesList } from './ChangesList.tsx'
import { ClaimPieces } from './ClaimPieces.tsx'
import type { RosterDeed } from './deeds.ts'
import { MissingNumbers } from './MissingNumbers.tsx'
import { MovedKinds, MovedList } from './MovedPanel.tsx'
import { isSought, ROSTER_ROWS, type RosterTab } from './reads.ts'
import { RemovedList } from './RemovedPanel.tsx'
import { READABLE, UnitLines, UnitSeek } from './RosterContents.tsx'
import { RosterSeek } from './RosterSeek.tsx'
import { NoPeople } from './RosterSheet.tsx'
import { standingOf } from './standing.ts'
import { usePeopleTable } from './use-people-table.tsx'
import type { RosterGo } from './use-roster-go.ts'
import type { PersonDto, Roster } from './use-roster.ts'
import { wholeName, useRosterUnits, unitOpen } from './units.ts'
import { tabsOf, useAsOf } from './head-words.ts'
import * as m from '#messages'

// The same people in the hand: the list comes first, and the units and what
// narrows it come up from below when they are asked for.

const styles = stylex.create({
  room: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', paddingBlockEnd: 24 },
  head: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 2,
    paddingBlockStart: 12,
    paddingInlineStart: layout.pageGutter,
    paddingInlineEnd: 6,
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
  key: { height: 44, gap: 6, paddingInline: 10, fontSize: 15, fontWeight: 500 },
  unit: {
    display: 'flex',
    maxWidth: '100%',
    height: 44,
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: 5,
    marginInlineStart: `calc(${layout.pageGutter} - 6px)`,
    paddingInline: 6,
    borderRadius: tokens.radiusMd,
    fontSize: 15,
    fontWeight: 500,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  unitName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  glyph: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  tools: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: 2,
    paddingBlockEnd: 6,
    paddingInline: layout.pageGutter,
  },
  filter: { height: 44, flexShrink: 0, fontSize: 15 },
  filterOn: { fontWeight: 600, boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  strip: { paddingBlockStart: 4 },
  tabs: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    display: 'flex',
    minHeight: 50,
    alignItems: 'center',
    marginBlockStart: 8,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    overflowX: 'auto',
    scrollbarWidth: 'none',
    backgroundColor: tokens.background,
  },
  narrowed: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 5,
    paddingInline: layout.pageGutter,
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
  },
  many: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  clear: {
    height: 44,
    marginInlineStart: 'auto',
    paddingInline: 0,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  missing: { paddingInline: `calc(${layout.pageGutter} - 8px)` },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 68,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 9,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '23px',
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  main: { minWidth: 0, flexGrow: 1 },
  named: { display: 'flex', alignItems: 'baseline', gap: 8 },
  name: { fontWeight: 500 },
  number: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  under: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 10,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  end: { flexShrink: 0, textAlign: 'end' },
  total: { display: 'block', fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  state: { display: 'block', fontSize: 13, lineHeight: '19px' },
  due: { color: tokens.warningForeground },
  quiet: { color: tokens.mutedForeground },
  pages: { paddingBlock: 12, paddingInline: layout.pageGutter },
  asOf: {
    margin: 0,
    paddingInline: layout.pageGutter,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  units: { marginInlineStart: -12, marginInlineEnd: -14 },
  find: { paddingInlineStart: 12, paddingInlineEnd: 14, paddingBlockEnd: 8 },
})

function PersonLine({ row, work, onOpen }: { row: PersonDto; work: Roster; onOpen: () => void }) {
  const { begun, labels, now, place } = work
  const { progress, says } = standingOf(row, now)
  const sought = place.table.search
  return (
    <button
      type="button"
      data-row={row.participantId}
      onClick={onOpen}
      {...stylex.props(styles.row)}
    >
      <span {...stylex.props(styles.main)}>
        <span {...stylex.props(styles.named)}>
          <span {...stylex.props(styles.name)}>
            <Marked text={row.name} sought={sought} />
          </span>
          <span {...stylex.props(styles.number)}>
            <Marked text={row.businessNo ?? ''} sought={sought} />
          </span>
        </span>
        <span {...stylex.props(styles.under)}>
          <span {...stylex.props(styles.unitName)}>{labels.get(row.unitId) ?? row.unitName}</span>
          <ClaimPieces claims={row.claims} room={18} />
        </span>
      </span>
      {begun && (
        <span {...stylex.props(styles.end)}>
          <span {...stylex.props(styles.total)}>
            {row.total === null ? null : points(row.total)}
          </span>
          <span
            {...stylex.props(
              styles.state,
              (progress === 'stuck' || progress === 'owner') && styles.due,
              progress === 'none' && styles.quiet,
            )}
          >
            {says}
          </span>
        </span>
      )}
    </button>
  )
}

function Pages({
  page,
  total,
  go,
  label,
}: {
  page: number
  total: number
  go: RosterGo
  label: string
}) {
  if (total <= ROSTER_ROWS) return null
  return (
    <div {...stylex.props(styles.pages)}>
      <Pager
        page={page}
        pageSize={ROSTER_ROWS}
        total={total}
        label={label}
        summary={m.people_shown({
          from: (page - 1) * ROSTER_ROWS + 1,
          to: Math.min(total, page * ROSTER_ROWS),
          total,
        })}
        touch
        onPage={(next) => go.update({ page: next === 1 ? '' : String(next) })}
      />
    </div>
  )
}

export function RosterPhone({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: Roster
  go: RosterGo
  onOpen: (personId: string) => void
  onDeed: (deed: RosterDeed) => void
}) {
  const { place, people, moved, removed, contents, may } = work
  const { tab, table } = place
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords('people')
  const asOf = useAsOf(work)
  const list = usePeopleTable({ work, words, onOpen })
  const tree = useRosterUnits(work)
  const [rise, setRise] = useState<'units' | 'filters' | null>(null)
  const page = people.data
  const total = page?.total ?? 0
  const add = may
    ? (numbers: readonly string[] = []) => onDeed({ kind: 'add', numbers })
    : undefined
  const reading = (
    read: {
      readonly data: unknown
      readonly error: unknown
      readonly isPending: boolean
      readonly isError: boolean
      readonly isFetching: boolean
      readonly refetch: () => unknown
    },
    children: ReactNode,
  ) => (
    <AsyncSection
      pending={read.isPending && !read.isError}
      error={read.isError && read.data === undefined ? failures.of(read.error) : null}
      retrying={read.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
    >
      {children}
    </AsyncSection>
  )
  return (
    <FolioSheet label={m.participantResults_tab()}>
      <div {...stylex.props(styles.room)}>
        <div {...stylex.props(styles.head)}>
          <h1 {...stylex.props(styles.title)}>{m.participantResults_tab()}</h1>
          <Button
            variant="ghost"
            onClick={() => onDeed({ kind: 'take', chosen: null })}
            className={stylex.props(styles.key).className}
          >
            <DownloadIcon aria-hidden />
            {m.records_export()}
          </Button>
          {add !== undefined && (
            <Button
              variant="ghost"
              onClick={() => add()}
              className={stylex.props(styles.key).className}
            >
              <PlusIcon aria-hidden />
              {m.people_addKey()}
            </Button>
          )}
        </div>
        {tree.all.length > 1 && (
          <button
            type="button"
            data-testid="choose-unit"
            aria-haspopup="dialog"
            onClick={() => setRise('units')}
            {...stylex.props(styles.unit)}
          >
            <span {...stylex.props(styles.unitName)}>
              {unitOpen(work)?.name ?? wholeName(work)}
            </span>
            <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
          </button>
        )}
        <div {...stylex.props(styles.tools)}>
          <RosterSeek work={work} go={go} moves={moves} onOpen={onOpen} />
          {tab === 'people' && (
            <Button
              variant="outline"
              onClick={() => setRise('filters')}
              className={
                stylex.props(styles.filter, Object.keys(table.filter).length > 0 && styles.filterOn)
                  .className
              }
            >
              {m.records_filter()}
            </Button>
          )}
        </div>
        {list.parts.length > 0 && (
          <>
            <PartKeys
              label={m.people_byState()}
              parts={list.parts}
              chosen={tab === 'people' ? list.statesChosen : []}
              onToggle={(state) =>
                tab === 'people'
                  ? moves.toggle('state', state)
                  : go.update({
                      tab: '',
                      kind: '',
                      f: JSON.stringify({ state: [state] }),
                      page: '',
                    })
              }
            />
            <div {...stylex.props(styles.strip)}>
              <PartStrip
                parts={list.parts}
                chosen={tab === 'people' ? list.statesChosen : []}
                pieces={48}
              />
            </div>
          </>
        )}
        <Tabs value={tab} onValueChange={(next) => go.toTab(next as RosterTab)}>
          <div {...stylex.props(styles.tabs)}>
            <FolioTabs
              label={m.participantResults_tab()}
              chosen={tab}
              tabs={tabsOf(work, true).map(({ count, ...one }) => ({
                ...one,
                ...(count === undefined || count === 0 ? {} : { count }),
              }))}
            />
          </div>
        </Tabs>
        {tab === 'people' && (
          <>
            {isSought(place) && page !== undefined && (
              <div role="status" data-testid="narrowed" {...stylex.props(styles.narrowed)}>
                {m.queue_narrowed()}
                <span {...stylex.props(styles.many)}>{words.count(total)}</span>
                {m.people_word()}
                <Button
                  variant="ghost"
                  onClick={go.clear}
                  className={stylex.props(styles.clear).className}
                >
                  {m.queue_clear()}
                </Button>
              </div>
            )}
            {(page?.missing.length ?? 0) > 0 && (
              <div {...stylex.props(styles.missing)}>
                <MissingNumbers missing={page!.missing} onAdd={add} />
              </div>
            )}
            {reading(
              people,
              page === undefined ? null : total === 0 ? (
                <NoPeople
                  work={work}
                  onClear={go.clear}
                  onAdd={add === undefined ? undefined : () => add()}
                />
              ) : (
                <div data-testid="people-list">
                  {page.items.map((row) => (
                    <PersonLine
                      key={row.participantId}
                      row={row}
                      work={work}
                      onOpen={() => onOpen(row.participantId)}
                    />
                  ))}
                </div>
              ),
            )}
            {page !== undefined && (
              <Pages page={page.page} total={total} go={go} label={m.roster_pager()} />
            )}
            {asOf !== undefined && total > 0 && <p {...stylex.props(styles.asOf)}>{asOf}</p>}
          </>
        )}
        {tab === 'moved' && (
          <>
            <MovedKinds work={work} go={go} />
            {reading(moved, <MovedList work={work} onOpen={onOpen} onDeed={onDeed} />)}
            {moved.data !== undefined && (
              <Pages
                page={moved.data.page}
                total={moved.data.total}
                go={go}
                label={m.people_movedPages()}
              />
            )}
          </>
        )}
        {tab === 'removed' && (
          <>
            {reading(removed, <RemovedList work={work} onOpen={onOpen} onDeed={onDeed} />)}
            {removed.data !== undefined && (
              <Pages
                page={removed.data.page}
                total={removed.data.total}
                go={go}
                label={m.people_removedPages()}
              />
            )}
          </>
        )}
        {tab === 'changes' && <ChangesList work={work} go={go} />}
      </div>
      <FolioRise open={rise === 'units'} title={m.table_units()} onClose={() => setRise(null)}>
        <div {...stylex.props(styles.units)}>
          {tree.all.length > READABLE && (
            <div {...stylex.props(styles.find)}>
              <UnitSeek tree={tree} />
            </div>
          )}
          {contents.data !== undefined && (
            <UnitLines
              work={work}
              go={go}
              tree={tree}
              marked={false}
              onChosen={() => setRise(null)}
            />
          )}
        </div>
      </FolioRise>
      <FiltersRise
        open={rise === 'filters'}
        onClose={() => setRise(null)}
        columns={list.columns.filter(({ kind }) => kind !== 'person' && kind !== 'unit')}
        facts={page?.facts ?? []}
        people={total}
        total={total}
        moves={moves}
        words={words}
      />
    </FolioSheet>
  )
}
