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
import { OutlineRows } from '@qualy/ui/outline'
import { useWhen } from '@qualy/web-runtime/when'
import { Marked } from '@qualy/web-table/marked'
import { PartLines } from '@qualy/web-table/part-bar'
import { ActsList } from './ActsList.tsx'
import { appointFor } from './begun.ts'
import { ChangeCodes, ChangeKeys, ChangeKinds, ChangeSays, NoChanges } from './ChangesPanel.tsx'
import { ChoiceRows } from './Choices.tsx'
import type { StaffDeed } from './deeds.ts'
import { DutyReviewers, NoDuties } from './DutiesPanel.tsx'
import { headParts, tabsOf } from './head-parts.tsx'
import { Mark } from './Mark.tsx'
import { postsOf } from './posts.ts'
import { isSought, STAFF_ROWS, type StaffTab } from './reads.ts'
import { rows as shared } from './row-styles.ts'
import { READABLE, UnitLines, UnitSeek } from './StaffContents.tsx'
import { Narrowed } from './StaffHead.tsx'
import { StaffTag } from './StaffName.tsx'
import { NobodyFound, NobodyYet } from './StaffPeople.tsx'
import { StaffSeek } from './StaffSeek.tsx'
import { StuckNotice } from './StaffSheet.tsx'
import {
  NoTemporary,
  StageBar,
  StageHeads,
  TemporaryKeys,
  TemporarySays,
} from './TemporaryPanel.tsx'
import { unitOpen, useStaffUnits } from './units.ts'
import type { StaffOpened } from './use-open-staff.ts'
import { type StaffGo, turnedOne } from './use-staff-go.ts'
import type { StaffRow } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { useStageSpans } from './use-stage-spans.ts'
import { CODES, codeName, codeNames, isLoss, KIND_WORD, LASTING_WORD, unitWord } from './words.ts'
import * as m from '#messages'

// The same staff in the hand: the list comes first, and the units and what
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
  stuck: {
    display: { default: 'flex', ':empty': 'none' },
    paddingBlockStart: 10,
    paddingInline: layout.pageGutter,
  },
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
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    paddingInline: layout.pageGutter,
  },
  over: {
    margin: 0,
    paddingBlock: 4,
    paddingInline: layout.pageGutter,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  row: {
    display: 'block',
    boxSizing: 'border-box',
    width: '100%',
    paddingBlock: 12,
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
  named: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 8 },
  name: { fontWeight: 600 },
  number: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  post: { display: 'flex', minWidth: 0, gap: 8 },
  quiet: { color: tokens.mutedForeground },
  small: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  told: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    fontSize: 13,
    lineHeight: '22px',
  },
  gain: { color: tokens.successForeground },
  due: { color: tokens.warningForeground },
  open: {
    display: 'block',
    width: '100%',
    padding: 0,
    borderRadius: 4,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  kind: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 },
  waits: { flexShrink: 0, marginInlineStart: 'auto', fontSize: 13, color: tokens.mutedForeground },
  many: { marginInlineStart: 4, fontWeight: 600, color: tokens.foreground },
  stages: { paddingBlockStart: 12 },
  pages: { paddingBlock: 12, paddingInline: layout.pageGutter },
  units: { marginInlineStart: -12, marginInlineEnd: -14 },
  find: { paddingInlineStart: 12, paddingInlineEnd: 14, paddingBlockEnd: 8 },
  filters: { marginInline: -10 },
  done: { height: 46, width: '100%', marginBlockStart: 14 },
})

function PersonLine({ row, work, onOpen }: { row: StaffRow; work: Staff; onOpen: () => void }) {
  const when = useWhen()
  const { person, marks, until } = row
  const posts = postsOf(row.holdings)
  const having = (mark: string) => CODES.filter((code) => marks[code] === mark)
  const does = codeNames([...having('held'), ...having('temporary')])
  const offered = codeNames(having('offered'))
  const off = codeNames(having('off'))
  const temporary = row.holdings.some(({ origin }) => origin === 'explicit')
  const sought = work.place.search
  return (
    <button type="button" data-row={person.userId} onClick={onOpen} {...stylex.props(styles.row)}>
      <span {...stylex.props(styles.named)}>
        <span {...stylex.props(styles.name)}>
          <Marked text={person.name} sought={sought} />
        </span>
        <span {...stylex.props(styles.number)}>
          <Marked text={person.businessNo ?? ''} sought={sought} />
        </span>
        {person.self && <StaffTag>{m.access_self()}</StaffTag>}
      </span>
      {posts !== null && (
        <span {...stylex.props(styles.post)}>
          <span {...stylex.props(styles.unitName)}>{posts.role}</span>
          <span {...stylex.props(styles.unitName, styles.quiet)}>
            {[posts.unit, posts.units, posts.more].filter((one) => one !== null).join(' ')}
          </span>
        </span>
      )}
      {does.length > 0 && (
        <span {...stylex.props(styles.small)}>
          {does.length > 3
            ? m.access_codesMany({
                named: does.slice(0, 3).join(m.records_pause()),
                count: does.length,
              })
            : does.join(m.records_pause())}
        </span>
      )}
      {off.length > 0 && (
        <span {...stylex.props(styles.told, styles.due)}>
          <Mark kind="off" size={18} />
          {m.access_markOff()} {off.join(m.records_pause())}
        </span>
      )}
      {offered.length > 0 && (
        <span {...stylex.props(styles.told, styles.gain)}>
          <Mark kind="offered" size={18} />
          {m.access_markOffered()} {offered.join(m.records_pause())}
        </span>
      )}
      {temporary && (
        <span {...stylex.props(styles.told, row.lasting === 'near' && styles.due)}>
          <Mark kind="temporary" size={18} />
          {m.access_markTemporary()}{' '}
          {until === null
            ? m.access_untilEnd()
            : m.access_endsAt({ at: when.dayUntil(Date.parse(until)) })}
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
  shown,
}: {
  page: number
  total: number
  go: StaffGo
  label: string
  shown: (range: { from: number; to: number; total: number }) => string
}) {
  if (total <= STAFF_ROWS) return null
  return (
    <div {...stylex.props(styles.pages)}>
      <Pager
        page={page}
        pageSize={STAFF_ROWS}
        total={total}
        label={label}
        summary={shown({
          from: (page - 1) * STAFF_ROWS + 1,
          to: Math.min(total, page * STAFF_ROWS),
          total,
        })}
        touch
        onPage={go.toPage}
      />
    </div>
  )
}

export function StaffPhone({
  work,
  go,
  opened,
  onDeed,
}: {
  work: Staff
  go: StaffGo
  opened: StaffOpened
  onDeed: (deed: StaffDeed) => void
}) {
  const { place, people, changes, temporary, duties, contents, over, now, batch } = work
  const { tab } = place
  const failures = useLoadFailure()
  const when = useWhen()
  const tree = useStaffUnits(work)
  const spans = useStageSpans(batch.id)
  const [rise, setRise] = useState<'units' | 'filters' | null>(null)
  const head = headParts(work, go)
  const acts = tab === 'acts'
  const toPerson = (id: string) => opened.open({ kind: 'person', id })
  const counts = people.data?.counts
  const filtered = place.roleIds.length + place.codes.length + (place.lasting === null ? 0 : 1) > 0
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
      skeleton={<OutlineRows />}
    >
      {children}
    </AsyncSection>
  )
  return (
    <FolioSheet label={m.access_tab()}>
      <div {...stylex.props(styles.room)}>
        <div {...stylex.props(styles.head)}>
          <h1 {...stylex.props(styles.title)}>{m.access_tab()}</h1>
          <Button
            variant="ghost"
            onClick={() => onDeed({ kind: 'export', whom: null })}
            className={stylex.props(styles.key).className}
          >
            <DownloadIcon aria-hidden />
            {m.records_export()}
          </Button>
          {!over && (
            <Button
              variant="ghost"
              onClick={() => onDeed({ kind: 'grant', begun: {} })}
              className={stylex.props(styles.key).className}
            >
              <PlusIcon aria-hidden />
              {m.access_grant()}
            </Button>
          )}
        </div>
        <button
          type="button"
          data-testid="choose-unit"
          aria-haspopup="dialog"
          onClick={() => setRise('units')}
          {...stylex.props(styles.unit)}
        >
          <span {...stylex.props(styles.unitName)}>
            {acts ? m.access_tabActs() : (unitOpen(work)?.name ?? m.access_everybody())}
          </span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
        </button>
        <div {...stylex.props(styles.tools)}>
          <StaffSeek work={work} go={go} />
          {tab === 'people' && (
            <Button
              variant="outline"
              onClick={() => setRise('filters')}
              className={stylex.props(styles.filter, filtered && styles.filterOn).className}
            >
              {m.records_filter()}
            </Button>
          )}
        </div>
        {over && <p {...stylex.props(styles.over)}>{m.access_over()}</p>}
        {!acts && (
          <PartLines
            hand
            label={m.access_byStanding()}
            parts={head?.parts ?? null}
            chosen={head?.chosen ?? []}
            onToggle={head?.onToggle ?? (() => undefined)}
          />
        )}
        {!acts && (
          <>
            <Tabs value={tab} onValueChange={(next) => go.toTab(next as StaffTab)}>
              <div {...stylex.props(styles.tabs)}>
                <FolioTabs label={m.access_tab()} chosen={tab} tabs={tabsOf(work)} />
              </div>
            </Tabs>
            <div {...stylex.props(styles.stuck)}>
              <StuckNotice work={work} go={go} />
            </div>
          </>
        )}
        {tab === 'people' && (
          <>
            {isSought(place) && people.data !== undefined && (
              <div {...stylex.props(styles.narrowed)}>
                <Narrowed work={work} go={go} />
              </div>
            )}
            {reading(
              people,
              people.data === undefined ? null : people.data.total === 0 ? (
                isSought(place) ? (
                  <NobodyFound go={go} />
                ) : (
                  <NobodyYet work={work} onDeed={onDeed} />
                )
              ) : (
                <div data-testid="people-list">
                  {people.data.items.map((row) => (
                    <PersonLine
                      key={row.person.userId}
                      row={row}
                      work={work}
                      onOpen={() => toPerson(row.person.userId)}
                    />
                  ))}
                  {!isSought(place) && place.unitId === null && (
                    <NobodyYet work={work} onDeed={onDeed} />
                  )}
                </div>
              ),
            )}
            {people.data !== undefined && (
              <Pages
                page={people.data.page}
                total={people.data.total}
                go={go}
                label={m.access_peoplePages()}
                shown={m.people_shown}
              />
            )}
          </>
        )}
        {tab === 'changes' && (
          <>
            <ChangeKinds work={work} go={go} />
            {reading(
              changes,
              changes.data === undefined ? null : changes.data.total === 0 ? (
                <NoChanges work={work} go={go} />
              ) : (
                <div data-testid="changes-list" {...stylex.props(shared.list)}>
                  {changes.data.items.map((change) => (
                    <section key={change.id} data-row={change.id} {...stylex.props(shared.one)}>
                      <button
                        type="button"
                        onClick={() => toPerson(change.person.userId)}
                        {...stylex.props(styles.open)}
                      >
                        <span {...stylex.props(shared.top)}>
                          <span {...stylex.props(styles.name)}>{change.person.name}</span>
                          <span {...stylex.props(styles.number)}>{change.person.businessNo}</span>
                          <span {...stylex.props(shared.topEnd, styles.kind)}>
                            <Mark kind={isLoss(change.kind) ? 'lost' : 'offered'} size={18} />
                            {KIND_WORD[change.kind]()}
                          </span>
                        </span>
                        <span {...stylex.props(shared.top)}>
                          <span {...stylex.props(styles.unitName)}>
                            {change.roleName}{' '}
                            <span {...stylex.props(styles.quiet)}>{unitWord(change)}</span>
                          </span>
                          <span {...stylex.props(shared.topEnd, styles.number)}>
                            {when.moment(Date.parse(change.happened.at))}
                          </span>
                        </span>
                        <ChangeCodes change={change} />
                      </button>
                      <ChangeSays
                        change={change}
                        onAppoint={over ? null : (one) => onDeed(appointFor(one))}
                      />
                      <ChangeKeys change={change} work={work} onDeed={onDeed} touch />
                    </section>
                  ))}
                </div>
              ),
            )}
            {changes.data !== undefined && (
              <Pages
                page={changes.data.page}
                total={changes.data.total}
                go={go}
                label={m.access_changesPages()}
                shown={m.access_shownItems}
              />
            )}
          </>
        )}
        {tab === 'temporary' && (
          <>
            {reading(
              temporary,
              temporary.data === undefined ? null : temporary.data.total === 0 ? (
                <NoTemporary work={work} go={go} />
              ) : (
                <div data-testid="temporary-list" {...stylex.props(shared.list)}>
                  {spans.length > 0 && (
                    <div {...stylex.props(styles.stages)}>
                      <StageHeads spans={spans} />
                    </div>
                  )}
                  {temporary.data.items.map((row) => (
                    <section
                      key={row.holding.assignmentId}
                      data-row={row.holding.assignmentId}
                      {...stylex.props(shared.one)}
                    >
                      <button
                        type="button"
                        onClick={() => toPerson(row.person.userId)}
                        {...stylex.props(styles.open)}
                      >
                        <span {...stylex.props(styles.named)}>
                          <span {...stylex.props(styles.name)}>{row.person.name}</span>
                          <span {...stylex.props(styles.number)}>{row.person.businessNo}</span>
                        </span>
                        <span {...stylex.props(styles.post)}>
                          <span {...stylex.props(styles.unitName)}>{row.holding.roleName}</span>
                          <span {...stylex.props(styles.unitName, styles.quiet)}>
                            {unitWord(row.holding)}
                          </span>
                        </span>
                      </button>
                      <StageBar row={row} spans={spans} now={now} />
                      <TemporarySays row={row} now={now} />
                      <TemporaryKeys row={row} over={over} onDeed={onDeed} touch />
                    </section>
                  ))}
                </div>
              ),
            )}
            {temporary.data !== undefined && (
              <Pages
                page={temporary.data.page}
                total={temporary.data.total}
                go={go}
                label={m.access_temporaryPages()}
                shown={m.access_shownItems}
              />
            )}
          </>
        )}
        {tab === 'duties' && (
          <>
            {reading(
              duties,
              duties.data === undefined ? null : duties.data.total === 0 ? (
                <NoDuties work={work} go={go} />
              ) : (
                <div data-testid="duties-list">
                  {duties.data.items.map((duty) => (
                    <button
                      key={duty.id}
                      type="button"
                      data-row={duty.id}
                      onClick={() => opened.open({ kind: 'duty', id: duty.id })}
                      {...stylex.props(styles.row)}
                    >
                      <span {...stylex.props(styles.named)}>
                        <span {...stylex.props(styles.name)}>{unitWord(duty)}</span>
                        <span {...stylex.props(styles.number, styles.unitName)}>
                          {duty.steps[0]}
                        </span>
                        <span {...stylex.props(styles.waits)}>
                          {m.access_columnWaiting()}
                          <span {...stylex.props(styles.many)}>
                            {m.queue_many({ count: duty.waiting })}
                          </span>
                        </span>
                      </span>
                      <DutyReviewers duty={duty} />
                    </button>
                  ))}
                </div>
              ),
            )}
            {duties.data !== undefined && (
              <Pages
                page={duties.data.page}
                total={duties.data.total}
                go={go}
                label={m.access_dutiesPages()}
                shown={m.access_shownItems}
              />
            )}
          </>
        )}
        {acts && <ActsList work={work} go={go} onOpen={(id) => opened.open({ kind: 'act', id })} />}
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
      <FolioRise open={rise === 'filters'} title={m.records_filter()} onClose={() => setRise(null)}>
        {counts !== undefined && (
          <div {...stylex.props(styles.filters)}>
            <ChoiceRows
              heading={m.access_columnPermissions()}
              choices={CODES.map((code) => ({
                key: code,
                name: codeName(code),
                many: counts.codes[code] ?? 0,
              }))}
              chosen={place.codes}
              onToggle={(code) => go.narrow({ can: turnedOne(place.codes, code) })}
            />
            <ChoiceRows
              heading={m.access_columnRole()}
              choices={counts.roles.map(({ id, name, many }) => ({ key: id, name, many }))}
              chosen={place.roleIds}
              onToggle={(id) => go.narrow({ role: turnedOne(place.roleIds, id) })}
            />
            <ChoiceRows
              heading={m.access_columnUntil()}
              choices={(['near', 'later', 'open'] as const).map((key) => ({
                key,
                name: LASTING_WORD[key](),
                many: counts.lasting[key],
              }))}
              chosen={place.lasting === null ? [] : [place.lasting]}
              onToggle={(key) => go.narrow({ lasting: place.lasting === key ? '' : key })}
            />
          </div>
        )}
        <Button onClick={() => setRise(null)} className={stylex.props(styles.done).className}>
          {m.access_showPeople({ count: people.data?.total ?? 0 })}
        </Button>
      </FolioRise>
    </FolioSheet>
  )
}
