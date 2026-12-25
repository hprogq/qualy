import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, DownloadIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { Tabs } from '@qualy/ui/tabs'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { pathOf } from '../claims/model.ts'
import { Worth } from '../round-claims/Worth.tsx'
import { FiltersRise } from '../table/FiltersRise.tsx'
import { Marked } from '../table/Marked.tsx'
import { PartKeys, PartStrip } from '../table/PartBar.tsx'
import { isNarrowed } from '../table/place.ts'
import { UnitsMenu } from '../table/TableMenus.tsx'
import { useColumnWords } from '../table/use-column-words.ts'
import { type TableMoves, useTablePlace } from '../table/use-place.ts'
import { ActsPanel } from './ActsPanel.tsx'
import { Deadline } from './Deadline.tsx'
import type { OfficeDeed } from './deeds.ts'
import { NoRecords } from './NoRecords.tsx'
import { FigureHeads, OfficeLines } from './OfficeContents.tsx'
import { OfficeSeek } from './OfficeSeek.tsx'
import { OFFICE_ROWS, type OfficeTab } from './reads.ts'
import { NothingRevoked, RevokedList } from './RevokedPanel.tsx'
import { OFFICE_STATE, RING_OF, waitsOn } from './standing.ts'
import { sheetTitle, tabsOf } from './head-words.ts'
import { EverybodyHas, UnrecordedList } from './UnrecordedPanel.tsx'
import type { OfficeGo } from './use-office-go.ts'
import type { Office, RecordDto } from './use-office.ts'
import { type PeopleWithout, usePeopleWithout } from './use-people-without.ts'
import { useRecordsTable } from './use-records-table.tsx'
import * as m from '#messages'

// The same in the hand, one step at a time: the questions, and the records of
// one of them. What may be done is at the thumb.

const styles = stylex.create({
  room: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', paddingBlockEnd: 24 },
  head: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: 16,
    paddingInline: layout.pageGutter,
  },
  headDeep: { paddingBlockStart: 8, paddingInline: 6 },
  grow: { flexGrow: 1 },
  title: {
    minWidth: 0,
    margin: 0,
    marginInlineEnd: 'auto',
    fontSize: 22,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  back: { height: 44, gap: 6, paddingInline: 10, fontSize: 15, fontWeight: 500 },
  glyph: { width: 19, height: 19 },
  note: { fontSize: 13, color: tokens.mutedForeground },
  named: { paddingInline: layout.pageGutter },
  path: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  until: { paddingBlockStart: 4 },
  tools: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: 12,
    paddingBlockEnd: 6,
    paddingInline: layout.pageGutter,
  },
  filter: { height: 44, flexShrink: 0, fontSize: 15 },
  // the unit is named in full before the field has room of its own
  unit: { display: 'flex', flexShrink: 0, maxWidth: '46%' },
  filterOn: { fontWeight: 600, boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  // the lines bring twelve and fourteen of their own
  contents: {
    paddingBlockStart: 8,
    paddingInlineStart: `calc(${layout.pageGutter} - 12px)`,
    paddingInlineEnd: `calc(${layout.pageGutter} - 14px)`,
  },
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
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 66,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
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
  name: { fontWeight: 500 },
  under: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  who: { color: tokens.foreground },
  beside: { marginInlineStart: 8 },
  end: { maxWidth: 132, flexShrink: 0, textAlign: 'end' },
  worth: { display: 'block', fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
  stands: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  due: { color: tokens.warningForeground },
  pages: { paddingBlock: 12, paddingInline: layout.pageGutter },
  acts: { paddingBlockStart: 6 },
  import: { height: 46, flexGrow: 1, flexBasis: '34%', fontSize: 15 },
  record: { height: 46, flexGrow: 2, flexBasis: '60%', fontSize: 15 },
})

function RecordLine({
  row,
  one,
  sought,
  onOpen,
}: {
  row: RecordDto
  /** the list is of one question, which need not be said again */
  one: boolean
  sought: string
  onOpen: () => void
}) {
  return (
    <button type="button" data-row={row.entryId} onClick={onOpen} {...stylex.props(styles.row)}>
      <ClaimRing state={RING_OF[row.state]} course={row.total === 0 ? null : row} size={24} />
      <span {...stylex.props(styles.main)}>
        <ClaimName name={row.name} question={row.itemTitle} xstyle={styles.name} />
        <span {...stylex.props(styles.under)}>
          <span {...stylex.props(styles.who)}>
            <Marked text={row.participantName} sought={sought} />
          </span>
          <span {...stylex.props(styles.beside)}>{row.unitName}</span>
          {!one && <span {...stylex.props(styles.beside)}>{row.itemTitle}</span>}
        </span>
      </span>
      <span {...stylex.props(styles.end)}>
        <span {...stylex.props(styles.worth)}>
          <Worth worth={row.worth} />
        </span>
        <span {...stylex.props(styles.stands, waitsOn(row.state) && styles.due)}>
          {OFFICE_STATE[row.state]()}
        </span>
      </span>
    </button>
  )
}

function Pages({
  page,
  total,
  moves,
  label,
  shown,
}: {
  page: number
  total: number
  moves: TableMoves
  label: string
  shown: (range: { from: number; to: number; total: number }) => string
}) {
  if (total <= OFFICE_ROWS) return null
  return (
    <div {...stylex.props(styles.pages)}>
      <Pager
        page={page}
        pageSize={OFFICE_ROWS}
        total={total}
        label={label}
        summary={shown({
          from: (page - 1) * OFFICE_ROWS + 1,
          to: Math.min(total, page * OFFICE_ROWS),
          total,
        })}
        touch
        onPage={(next) => moves.go({ page: next })}
      />
    </div>
  )
}

/** what may be done here, at the thumb */
function Keys({
  work,
  onDeed,
  record,
}: {
  work: Office
  onDeed: (deed: OfficeDeed) => void
  /** the people taken in the list, to be recorded on */
  record?: { readonly many: number; readonly go: () => void } | undefined
}) {
  const { itemId } = work.place
  if (!work.may) return null
  return (
    <FolioFoot label={m.record_tab()}>
      <Button
        variant="outline"
        onClick={() => onDeed({ kind: 'import', itemId })}
        className={stylex.props(styles.import).className}
      >
        {m.office_import()}
      </Button>
      <Button
        onClick={record?.go ?? (() => onDeed({ kind: 'record', itemId, people: [] }))}
        className={stylex.props(styles.record).className}
      >
        {record === undefined ? m.office_record() : m.office_recordKey({ count: record.many })}
      </Button>
    </FolioFoot>
  )
}

function Records({
  work,
  go,
  moves,
  onOpen,
  taking,
}: {
  work: Office
  go: OfficeGo
  moves: TableMoves
  onOpen: (entryId: string) => void
  taking: PeopleWithout
}) {
  const { place, page, records, unrecorded, revoked } = work
  const { tab, table: at } = place
  const failures = useLoadFailure()
  const words = useColumnWords()
  const [filtering, setFiltering] = useState(false)
  const table = useRecordsTable({ work, words, onOpen })
  const read = tab === 'open' ? unrecorded : tab === 'revoked' ? revoked : records
  const total = page?.total ?? 0
  const narrowed = isNarrowed(at) || place.act !== null
  const units = read.data?.units
  const body: ReactNode =
    tab === 'open' ? (
      unrecorded.data === undefined ? null : unrecorded.data.total === 0 ? (
        <EverybodyHas work={work} onClear={go.clear} />
      ) : (
        <>
          <UnrecordedList work={work} taking={taking} />
          <Pages
            page={unrecorded.data.page}
            total={unrecorded.data.total}
            moves={moves}
            label={m.office_openPages()}
            shown={m.people_shown}
          />
        </>
      )
    ) : tab === 'revoked' ? (
      revoked.data === undefined ? null : revoked.data.total === 0 ? (
        <NothingRevoked work={work} onClear={go.clear} />
      ) : (
        <>
          <RevokedList work={work} onOpen={onOpen} />
          <Pages
            page={revoked.data.page}
            total={revoked.data.total}
            moves={moves}
            label={m.office_revokedPages()}
            shown={m.queue_shown}
          />
        </>
      )
    ) : page === undefined ? null : total === 0 ? (
      <NoRecords work={work} onClear={narrowed ? go.clear : undefined} />
    ) : (
      <>
        <div data-testid="records-list">
          {page.items.map((row) => (
            <RecordLine
              key={row.entryId}
              row={row}
              one={place.itemId !== null}
              sought={at.search}
              onOpen={() => onOpen(row.entryId)}
            />
          ))}
        </div>
        <Pages
          page={page.page}
          total={total}
          moves={moves}
          label={m.office_pages()}
          shown={m.queue_shown}
        />
      </>
    )
  return (
    <>
      {table.parts.length > 0 && (
        <PartKeys
          label={m.office_byState()}
          parts={table.parts}
          chosen={tab === 'records' ? table.statesChosen : []}
          onToggle={(state) =>
            tab === 'records'
              ? moves.toggle('state', state)
              : go.update({ tab: '', f: JSON.stringify({ state: [state] }), page: '' })
          }
        />
      )}
      <div {...stylex.props(styles.strip)}>
        <PartStrip
          parts={table.parts}
          chosen={tab === 'records' ? table.statesChosen : []}
          pieces={48}
        />
      </div>
      <Tabs value={tab} onValueChange={(next) => go.toTab(next as OfficeTab)}>
        <div {...stylex.props(styles.tabs)}>
          <FolioTabs label={m.record_tab()} chosen={tab} tabs={tabsOf(work)} />
        </div>
      </Tabs>
      <div {...stylex.props(styles.tools)}>
        <OfficeSeek work={work} go={go} moves={moves} />
        {tab === 'records' ? (
          <Button
            variant="outline"
            onClick={() => setFiltering(true)}
            className={
              stylex.props(styles.filter, Object.keys(at.filter).length > 0 && styles.filterOn)
                .className
            }
          >
            {m.records_filter()}
          </Button>
        ) : (
          units !== undefined && (
            <span {...stylex.props(styles.unit)}>
              <UnitsMenu
                units={units}
                chosen={at.unitId}
                all={units.reduce((sum, unit) => sum + unit.many, 0)}
                words={words}
                onChoose={(unitId) => moves.go({ unitId })}
              />
            </span>
          )
        )}
      </div>
      {tab === 'records' && narrowed && page !== undefined && (
        <div role="status" data-testid="narrowed" {...stylex.props(styles.narrowed)}>
          {m.queue_narrowed()}
          <span {...stylex.props(styles.many)}>{words.count(total)}</span>
          {m.records_unitWord()}
          <Button
            variant="ghost"
            onClick={go.clear}
            className={stylex.props(styles.clear).className}
          >
            {m.queue_clear()}
          </Button>
        </div>
      )}
      <AsyncSection
        pending={read.isPending && !read.isError}
        error={read.isError && read.data === undefined ? failures.of(read.error) : null}
        retrying={read.isFetching}
        headingLevel={2}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
      >
        {body}
      </AsyncSection>
      <FiltersRise
        open={filtering}
        onClose={() => setFiltering(false)}
        // only what was read can be told, and a column that is left out was not
        columns={table.columns}
        facts={page?.facts ?? []}
        people={page?.people ?? 0}
        total={total}
        moves={moves}
        words={words}
      />
    </>
  )
}

export function OfficePhone({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: Office
  go: OfficeGo
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: OfficeDeed) => void
}) {
  const { place, item, groups } = work
  const moves = useTablePlace()
  const taking = usePeopleWithout(work)
  if (!place.opened)
    return (
      <FolioSheet label={m.record_tab()}>
        <div {...stylex.props(styles.room)}>
          <div {...stylex.props(styles.head)}>
            <h1 {...stylex.props(styles.title)}>{m.record_tab()}</h1>
            <span {...stylex.props(styles.note)}>
              <FigureHeads />
            </span>
          </div>
          <div {...stylex.props(styles.named)}>
            <Deadline work={work} />
          </div>
          <div {...stylex.props(styles.tools)}>
            {/* what is looked for is looked for in all of them */}
            <OfficeSeek
              work={work}
              go={go}
              moves={{
                ...moves,
                go: ({ search = '' }) => go.toRecords(null, 'records', { q: search }),
              }}
            />
          </div>
          <nav aria-label={m.office_contents()} {...stylex.props(styles.contents)}>
            <OfficeLines work={work} go={go} open={false} />
          </nav>
        </div>
        <Keys work={work} onDeed={onDeed} />
      </FolioSheet>
    )
  const ofActs = place.view === 'acts'
  const title = sheetTitle(work)
  const { chosen } = taking
  return (
    <FolioSheet label={title}>
      <div {...stylex.props(styles.room)}>
        <div {...stylex.props(styles.head, styles.headDeep)}>
          <Button
            variant="ghost"
            onClick={go.toContents}
            className={stylex.props(styles.back).className}
          >
            <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
            {m.record_tab()}
          </Button>
          <span {...stylex.props(styles.grow)} />
          {!ofActs && (
            <Button
              variant="ghost"
              onClick={() => onDeed({ kind: 'take', picked: [] })}
              className={stylex.props(styles.back).className}
            >
              <DownloadIcon aria-hidden />
              {m.records_export()}
            </Button>
          )}
        </div>
        <div {...stylex.props(styles.named)}>
          {item !== undefined && !ofActs && (
            <div {...stylex.props(styles.path)}>{pathOf(item, groups).join(' / ')}</div>
          )}
          <h1 {...stylex.props(styles.title)}>{title}</h1>
          {!ofActs && (
            <div {...stylex.props(styles.until)}>
              <Deadline work={work} />
            </div>
          )}
        </div>
        {ofActs ? (
          <>
            <div {...stylex.props(styles.tools)}>
              <OfficeSeek work={work} go={go} moves={moves} />
            </div>
            <div {...stylex.props(styles.acts)}>
              <ActsPanel work={work} go={go} onOpen={onOpen} onDeed={onDeed} />
            </div>
          </>
        ) : (
          <Records work={work} go={go} moves={moves} onOpen={onOpen} taking={taking} />
        )}
      </div>
      <Keys
        work={work}
        onDeed={onDeed}
        record={
          place.view === 'records' && place.tab === 'open' && chosen.length > 0
            ? {
                many: chosen.length,
                go: () => onDeed({ kind: 'record', itemId: place.itemId, people: chosen }),
              }
            : undefined
        }
      />
    </FolioSheet>
  )
}
