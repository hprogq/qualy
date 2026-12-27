import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, ChevronRightIcon, DownloadIcon, HistoryIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { Ring } from '@qualy/ui/ring'
import { Tabs } from '@qualy/ui/tabs'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Bone, OutlineRows, waveAt, Words } from '@qualy/ui/outline'
import { useWhen } from '@qualy/web-runtime/when'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { pathOf } from '../claims/model.ts'
import { stepWord, titleOf } from '../claims/words.ts'
import { useList } from '@qualy/web-i18n'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { type Part, PartDot, PartLines } from '@qualy/web-table/part-bar'
import { isNarrowed } from '@qualy/web-table/place'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { type TableMoves, useTablePlace } from '@qualy/web-table/use-place'
import { useStepInto } from '../contents/use-step-into.ts'
import { FieldsOutline } from './ClaimsOutline.tsx'
import { SpanKeys } from './ActsSheet.tsx'
import { kindRing, kindsOn, kindsOver } from './checks/kinds.ts'
import { QuestionChecks } from './checks/QuestionChecks.tsx'
import { RoundChecks } from './checks/RoundChecks.tsx'
import { ClaimsHand } from './ClaimsContents.tsx'
import type { Deed } from './deeds.ts'
import { BasisKeys, FieldsPanel } from './FieldsPanel.tsx'
import { FiltersRise } from '@qualy/web-table/filters-rise'
import { NoClaims } from './NoClaims.tsx'
import { CLAIM_ROWS, type ClaimTab, EVERYTHING } from './reads.ts'
import { Seek } from './Seek.tsx'
import { RING_OF, standingWord, VERDICT_TONE, VERDICT_WORD } from './standing.ts'
import { kindsToCheck, toCheckOn } from './to-check.ts'
import { useActsTable } from './use-acts-table.tsx'
import { useClaimsTable } from './use-claims-table.tsx'
import type { ClaimsGo } from './use-claims-go.ts'
import type { ClaimDto, RoundActDto, RoundClaims } from './use-round-claims.ts'
import { Worth } from './Worth.tsx'
import * as m from '#messages'

// The same claims in the hand, one step at a time: the questions, the claims
// of one of them, and one kind of what is worth another look.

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
  tools: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: 12,
    paddingBlockEnd: 6,
    paddingInline: layout.pageGutter,
  },
  filter: { height: 44, flexShrink: 0, fontSize: 15 },
  filterOn: { fontWeight: 600, boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  tabs: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    display: 'flex',
    alignItems: 'center',
    minHeight: 50,
    marginBlockStart: 8,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.background,
  },
  spans: { paddingBlock: 12, paddingInline: layout.pageGutter },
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
  list: { display: 'flex', flexDirection: 'column', flexGrow: 1 },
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
  inset: { paddingInline: layout.pageGutter },
  basis: { paddingBlockStart: 14 },
  // ---- the kinds of what is worth another look ----
  kinds: { paddingInline: layout.pageGutter },
  kind: {
    display: 'flex',
    width: '100%',
    minHeight: 70,
    alignItems: 'center',
    gap: 14,
    paddingBlock: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  kindName: { display: 'block', fontSize: 15, fontWeight: 600 },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
  chevron: { width: 17, height: 17, flexShrink: 0, color: tokens.mutedForeground },
  toKinds: {
    alignSelf: 'flex-start',
    marginInlineStart: 6,
    marginBlockStart: 4,
    color: tokens.surfaceMutedForeground,
  },
})

const TAB_WORD: Readonly<Record<ClaimTab, () => string>> = {
  records: () => m.records_records(),
  fields: () => m.records_fields(),
  checks: () => m.records_checks(),
}

function ClaimLine({
  row,
  one,
  onOpen,
}: {
  row: ClaimDto
  /** the list is of one question, which need not be said again */
  one: boolean
  onOpen: () => void
}) {
  const waits = row.state === 'owner' || row.state === 'stuck'
  return (
    <button type="button" data-row={row.entryId} onClick={onOpen} {...stylex.props(styles.row)}>
      <ClaimRing state={RING_OF[row.state]} course={row.total === 0 ? null : row} size={24} />
      <span {...stylex.props(styles.main)}>
        <ClaimName name={row.name} question={row.itemTitle} xstyle={styles.name} />
        <span {...stylex.props(styles.under)}>
          <span {...stylex.props(styles.who)}>{row.participantName}</span>
          <span {...stylex.props(styles.beside)}>{row.unitName}</span>
          {!one && <span {...stylex.props(styles.beside)}>{row.itemTitle}</span>}
        </span>
      </span>
      <span {...stylex.props(styles.end)}>
        <span {...stylex.props(styles.worth)}>
          <Worth worth={row.worth} />
        </span>
        <span {...stylex.props(styles.stands, waits && styles.due)}>{standingWord(row)}</span>
      </span>
    </button>
  )
}

function ActLine({ row, onOpen }: { row: RoundActDto; onOpen: () => void }) {
  const when = useWhen()
  const listed = useList()
  return (
    <button type="button" data-row={row.id} onClick={onOpen} {...stylex.props(styles.row)}>
      <PartDot tone={VERDICT_TONE[row.verdict]} />
      <span {...stylex.props(styles.main)}>
        <span {...stylex.props(styles.name)}>
          {row.by?.name ?? m.records_nobody()}
          <span {...stylex.props(styles.note, styles.beside)}>
            {row.step === null ? null : stepWord(row.step, listed)}
          </span>
        </span>
        <span {...stylex.props(styles.under)}>
          <span {...stylex.props(styles.who)}>{row.participantName}</span>
          <span {...stylex.props(styles.beside)}>{titleOf(row.name, row.itemTitle)}</span>
        </span>
      </span>
      <span {...stylex.props(styles.end)}>
        <span {...stylex.props(styles.worth)}>{VERDICT_WORD[row.verdict]()}</span>
        <span {...stylex.props(styles.stands)}>{when.moment(Date.parse(row.at))}</span>
      </span>
    </button>
  )
}

/** such rows before they are here, with a ring or a dot before each */
function RowsWait({ mark }: { mark: number }) {
  return (
    <div aria-hidden {...stylex.props(styles.waits)}>
      {[148, 112, 176, 128, 160, 104, 140, 168].map((width, at) => (
        <div key={at} {...stylex.props(styles.row, waveAt(at))}>
          <Bone w={mark} h={mark} round />
          <span {...stylex.props(styles.main)}>
            <Words w={width} xstyle={styles.name} />
            <Words w={width * 0.8} h={9} xstyle={styles.under} />
          </span>
          <span {...stylex.props(styles.end)}>
            <Words w={34} end xstyle={styles.worth} />
            <Words w={48} h={9} end xstyle={styles.stands} />
          </span>
        </div>
      ))}
    </div>
  )
}

/** what stands over a list: how its rows stand, the field that finds one, and what narrows it */
function ListTools({
  work,
  go,
  moves,
  narrowed,
  total,
  filtered,
  onFilter,
  onClear,
}: {
  work: RoundClaims
  go: ClaimsGo
  moves: TableMoves
  narrowed: boolean
  total: number
  filtered: boolean
  onFilter: () => void
  onClear: () => void
}) {
  const words = useColumnWords()
  return (
    <>
      <div {...stylex.props(styles.tools)}>
        <Seek work={work} go={go} moves={moves} />
        <Button
          variant="outline"
          onClick={onFilter}
          className={stylex.props(styles.filter, filtered && styles.filterOn).className}
        >
          {m.records_filter()}
        </Button>
      </div>
      {narrowed && (
        <div role="status" data-testid="narrowed" {...stylex.props(styles.narrowed)}>
          {m.queue_narrowed()}
          <span {...stylex.props(styles.many)}>{words.count(total)}</span>
          {m.records_unitWord()}
          <Button
            variant="ghost"
            onClick={onClear}
            className={stylex.props(styles.clear).className}
          >
            {m.queue_clear()}
          </Button>
        </div>
      )}
    </>
  )
}

const Bar = ({
  label,
  parts,
  chosen,
  onToggle,
}: {
  label: string
  parts: readonly Part[] | null
  chosen: readonly string[]
  onToggle: (key: string) => void
}) => <PartLines hand label={label} parts={parts} chosen={chosen} onToggle={onToggle} />

function Pages({
  page,
  total,
  moves,
  label,
}: {
  page: number
  total: number
  moves: TableMoves
  label: string
}) {
  if (total === 0) return null
  return (
    <div {...stylex.props(styles.pages)}>
      <Pager
        page={page}
        pageSize={CLAIM_ROWS}
        total={total}
        label={label}
        summary={m.queue_shown({
          from: (page - 1) * CLAIM_ROWS + 1,
          to: Math.min(total, page * CLAIM_ROWS),
          total,
        })}
        touch
        onPage={(next) => moves.go({ page: next })}
      />
    </div>
  )
}

function Claims({
  work,
  go,
  moves,
  onOpen,
  onDeed,
}: {
  work: RoundClaims
  go: ClaimsGo
  moves: TableMoves
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: Deed) => void
}) {
  const { place, tab, page } = work
  const failures = useLoadFailure()
  const words = useColumnWords()
  const [filtering, setFiltering] = useState(false)
  const table = useClaimsTable({ work, page, table: place.table, words, onOpen })
  const reading = tab === 'fields' ? work.fields : work.claims
  const total = page?.total ?? 0
  const narrowed = isNarrowed(place.table) || place.people.length > 0
  const clear = () => go.update({ q: '', f: '', unit: '', who: '', page: '' })
  const toCheck =
    place.itemId === null
      ? kindsToCheck(work.findings.data).length
      : (toCheckOn(work.findings.data).get(place.itemId) ?? 0)
  return (
    <>
      <Bar
        label={m.records_byState()}
        parts={table.parts}
        chosen={tab === 'checks' ? [] : table.statesChosen}
        onToggle={(state) =>
          tab === 'checks'
            ? go.update({ tab: '', f: JSON.stringify({ state: [state] }), page: '' })
            : moves.toggle('state', state)
        }
      />
      {work.tabs.length > 1 && (
        <Tabs value={tab} onValueChange={(next) => go.toTab(next as ClaimTab)}>
          <div {...stylex.props(styles.tabs)}>
            <FolioTabs
              label={m.records_tab()}
              chosen={tab}
              tabs={work.tabs.map((value) => ({
                value,
                name: TAB_WORD[value](),
                ...(value === 'checks' ? { count: toCheck, due: true } : {}),
              }))}
            />
          </div>
        </Tabs>
      )}
      {tab === 'checks' ? (
        <Checks work={work} go={go} onOpen={onOpen} onDeed={onDeed} />
      ) : (
        <>
          <ListTools
            work={work}
            go={go}
            moves={moves}
            narrowed={narrowed}
            total={total}
            filtered={Object.keys(place.table.filter).length > 0}
            onFilter={() => setFiltering(true)}
            onClear={clear}
          />
          <AsyncSection
            pending={reading.isPending && !reading.isError}
            error={reading.isError && page === undefined ? failures.of(reading.error) : null}
            retrying={reading.isFetching}
            headingLevel={2}
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => void reading.refetch()}
            skeleton={tab === 'fields' ? <FieldsOutline /> : <RowsWait mark={24} />}
          >
            {page === undefined ? null : total === 0 ? (
              <NoClaims work={work} go={go} onClear={isNarrowed(place.table) ? clear : undefined} />
            ) : tab === 'fields' ? (
              <div {...stylex.props(styles.inset)}>
                <div {...stylex.props(styles.basis)}>
                  <BasisKeys work={work} go={go} touch />
                </div>
                <FieldsPanel work={work} go={go} words={words} columns={table.all} />
              </div>
            ) : (
              <div data-testid="claims-list" {...stylex.props(styles.list)}>
                {page.items.map((row) => (
                  <ClaimLine
                    key={row.entryId}
                    row={row}
                    one={place.itemId !== null}
                    onOpen={() => onOpen(row.entryId)}
                  />
                ))}
              </div>
            )}
          </AsyncSection>
          {tab === 'records' && page !== undefined && (
            <Pages page={page.page} total={total} moves={moves} label={m.records_pages()} />
          )}
        </>
      )}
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

function Checks({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: RoundClaims
  go: ClaimsGo
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: Deed) => void
}) {
  const { place, findings, ofQuestion } = work
  const failures = useLoadFailure()
  const read = place.itemId === null ? findings : ofQuestion
  const kinds =
    place.itemId === null
      ? findings.data === undefined
        ? []
        : kindsOver(findings.data)
      : ofQuestion.data === undefined
        ? []
        : kindsOn(ofQuestion.data)
  const kind = kinds.find((one) => one.kind === place.check)?.kind ?? null
  return (
    <AsyncSection
      pending={read.isPending && !read.isError}
      error={read.isError && read.data === undefined ? failures.of(read.error) : null}
      retrying={read.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
      skeleton={<OutlineRows rows={5} height={76} lead="ring" />}
    >
      {kind === null ? (
        <div {...stylex.props(styles.kinds)}>
          {kinds.map((line) => (
            <button
              key={line.kind}
              type="button"
              data-kind={line.kind}
              onClick={() => go.update({ check: line.kind, groups: '' })}
              {...stylex.props(styles.kind)}
            >
              <Ring pieces={kindRing(line)} size={22} />
              <span {...stylex.props(styles.main)}>
                <span {...stylex.props(styles.kindName)}>{line.name}</span>
                <span {...stylex.props(styles.under)}>{line.about}</span>
              </span>
              <span {...stylex.props(styles.many)}>{m.queue_many({ count: line.many })}</span>
              <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />
            </button>
          ))}
        </div>
      ) : (
        <>
          <Button
            variant="ghost"
            onClick={() => go.update({ check: '', groups: '' })}
            className={stylex.props(styles.back, styles.toKinds).className}
          >
            <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
            {m.records_everyCheck()}
          </Button>
          {place.itemId === null
            ? findings.data !== undefined && (
                <RoundChecks work={work} go={go} kind={kind} findings={findings.data} />
              )
            : ofQuestion.data !== undefined && (
                <QuestionChecks
                  key={`${place.itemId}:${kind}`}
                  work={work}
                  go={go}
                  kind={kind}
                  findings={ofQuestion.data}
                  onOpen={onOpen}
                  onDeed={onDeed}
                />
              )}
        </>
      )}
    </AsyncSection>
  )
}

function Acts({
  work,
  go,
  moves,
  onOpen,
}: {
  work: RoundClaims
  go: ClaimsGo
  moves: TableMoves
  onOpen: (entryId: string, among?: readonly string[]) => void
}) {
  const { place, acts } = work
  const failures = useLoadFailure()
  const words = useColumnWords()
  const [filtering, setFiltering] = useState(false)
  const page = acts.data
  const rows = page?.items ?? []
  const open = (entryId: string) => onOpen(entryId, [...new Set(rows.map((row) => row.entryId))])
  const table = useActsTable({
    work,
    page,
    table: place.table,
    words,
    onOpen: (act) => open(act.entryId),
  })
  const total = page?.total ?? 0
  const narrowed = isNarrowed(place.table) || place.people.length > 0 || place.span !== null
  const clear = () => go.update({ q: '', f: '', unit: '', who: '', when: '', page: '' })
  return (
    <>
      <Bar
        label={m.records_byVerdict()}
        parts={table.parts}
        chosen={table.verdictsChosen}
        onToggle={(verdict) => moves.toggle('verdict', verdict)}
      />
      <div {...stylex.props(styles.spans)}>
        <SpanKeys work={work} go={go} touch />
      </div>
      <ListTools
        work={work}
        go={go}
        moves={moves}
        narrowed={narrowed}
        total={total}
        filtered={Object.keys(place.table.filter).length > 0}
        onFilter={() => setFiltering(true)}
        onClear={clear}
      />
      <AsyncSection
        pending={acts.isPending && !acts.isError}
        error={acts.isError && page === undefined ? failures.of(acts.error) : null}
        retrying={acts.isFetching}
        headingLevel={2}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void acts.refetch()}
        skeleton={<RowsWait mark={8} />}
      >
        {page === undefined ? null : total === 0 ? (
          <NothingHere
            state={narrowed ? 'narrowed' : 'none'}
            title={(narrowed ? m.records_noActMatch : m.records_noActsYet)()}
            says={(narrowed ? m.queue_noMatchSays : m.records_noActsSays)()}
            icon={HistoryIcon}
          />
        ) : (
          <div data-testid="claims-list" {...stylex.props(styles.list)}>
            {rows.map((row) => (
              <ActLine key={row.id} row={row} onOpen={() => open(row.entryId)} />
            ))}
          </div>
        )}
      </AsyncSection>
      {page !== undefined && (
        <Pages page={page.page} total={total} moves={moves} label={m.records_actPages()} />
      )}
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

export function ClaimsPhone({
  work,
  go,
  wayBack,
  onOpen,
  onDeed,
}: {
  work: RoundClaims
  go: ClaimsGo
  /** the way back to the page somebody came from, where they came from one */
  wayBack: ReactNode
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: Deed) => void
}) {
  const { place, item, groups } = work
  const moves = useTablePlace()
  const step = useStepInto(place.opened)
  // whatever is opened from the contents is a step to come back from
  const into: ClaimsGo = {
    ...go,
    toClaims: (id, tab, more) => {
      step.into()
      go.toClaims(id, tab, more, 'push')
    },
    toActs: (more) => {
      step.into()
      go.toActs(more, 'push')
    },
  }
  if (!place.opened)
    return (
      <FolioSheet label={m.records_tab()}>
        <div {...stylex.props(styles.room)}>
          <div {...stylex.props(styles.head)}>
            <h1 {...stylex.props(styles.title)}>{m.records_tab()}</h1>
          </div>
          <div {...stylex.props(styles.tools)}>
            <Seek
              work={work}
              go={go}
              moves={moves}
              onWords={() => go.update({ item: EVERYTHING })}
            />
          </div>
          <nav aria-label={m.records_contents()}>
            <ClaimsHand work={work} go={into} />
          </nav>
        </div>
      </FolioSheet>
    )
  const ofActs = place.view === 'acts'
  const title = ofActs
    ? m.records_acts()
    : place.itemId === null
      ? m.records_all()
      : (item?.title ?? m.queue_question())
  return (
    <FolioSheet label={title}>
      <div {...stylex.props(styles.room)}>
        <div {...stylex.props(styles.head, styles.headDeep)}>
          <Button
            variant="ghost"
            onClick={() => step.back(go.toContents)}
            className={stylex.props(styles.back).className}
          >
            <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
            {m.records_tab()}
          </Button>
          <span {...stylex.props(styles.grow)} />
          <Button
            variant="ghost"
            onClick={() => onDeed({ kind: 'export', picked: [] })}
            className={stylex.props(styles.back).className}
          >
            <DownloadIcon aria-hidden />
            {m.records_export()}
          </Button>
        </div>
        <div {...stylex.props(styles.named)}>
          {wayBack}
          {item !== undefined && !ofActs && (
            <div {...stylex.props(styles.path)}>{pathOf(item, groups).join(' / ')}</div>
          )}
          <h1 {...stylex.props(styles.title)}>{title}</h1>
        </div>
        {ofActs ? (
          <Acts work={work} go={go} moves={moves} onOpen={onOpen} />
        ) : (
          <Claims work={work} go={go} moves={moves} onOpen={onOpen} onDeed={onDeed} />
        )}
      </div>
    </FolioSheet>
  )
}
