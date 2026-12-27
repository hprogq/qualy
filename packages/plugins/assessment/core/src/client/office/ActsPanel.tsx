import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ChevronDownIcon,
  FileInputIcon,
  HistoryIcon,
  PencilLineIcon,
  PlusIcon,
  Undo2Icon,
} from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { assessmentApi } from '../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { FieldCell } from '@qualy/web-table/field-cell'
import { Marked } from '@qualy/web-table/marked'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { fieldColumns } from '../claims/field-columns.ts'
import { actAbout, actLeft, actReason, actTitle } from './act-words.ts'
import type { OfficeDeed } from './deeds.ts'
import { whyRefused } from './refusal-words.ts'
import { SourceFile, TakeSource } from './SourceFile.tsx'
import type { OfficeGo } from './use-office-go.ts'
import type { ActDto, ActRow, Office } from './use-office.ts'
import * as m from '#messages'

// Each time the office did something, a line for each: how many it was about,
// on which question, what was said, when and by whom. A line opens to all of
// it, and from there an act can be taken back as a whole.

const styles = stylex.create({
  list: {
    display: 'flex',
    flexDirection: 'column',
    paddingInline: { default: 20, [breakpoints.phone]: `calc(${layout.pageGutter} - 8px)` },
    paddingBlock: 4,
  },
  one: {
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  line: {
    display: 'grid',
    boxSizing: 'border-box',
    width: '100%',
    gridTemplateColumns: {
      default: '32px minmax(0, 1fr) auto 16px',
      [breakpoints.phone]: '32px minmax(0, 1fr)',
    },
    alignItems: { default: 'center', [breakpoints.phone]: 'start' },
    columnGap: 14,
    paddingBlock: 12,
    paddingInline: 8,
    borderRadius: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  seat: {
    display: 'grid',
    width: 32,
    height: 32,
    placeItems: 'center',
    borderRadius: '50%',
    backgroundColor: tokens.surfaceMuted,
  },
  glyph: { width: 15, height: 15 },
  said: { minWidth: 0 },
  first: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
  },
  title: { flexShrink: 0, fontWeight: 600 },
  item: { fontWeight: 500 },
  about: { minWidth: 0, color: tokens.surfaceMutedForeground, overflowWrap: 'anywhere' },
  under: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    columnGap: 10,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  reason: { minWidth: 0, overflowWrap: 'anywhere' },
  left: { flexShrink: 0, color: tokens.warningForeground },
  when: {
    gridColumnStart: { default: 'auto', [breakpoints.phone]: 2 },
    display: { default: 'block', [breakpoints.phone]: 'flex' },
    columnGap: 10,
    fontSize: 13,
    lineHeight: '20px',
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  by: { display: 'block' },
  fold: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    width: 15,
    height: 15,
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(180deg)' },
  still: { cursor: 'default', backgroundColor: 'transparent' },
  noGlyph: { backgroundColor: 'transparent' },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
  more: {
    paddingBlockStart: 2,
    paddingBlockEnd: 18,
    paddingInlineStart: { default: 54, [breakpoints.phone]: 8 },
    paddingInlineEnd: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'fit-content(9rem) minmax(0, 1fr)',
    columnGap: 26,
    rowGap: 4,
    margin: 0,
  },
  factName: { color: tokens.mutedForeground },
  factSays: { margin: 0, overflowWrap: 'anywhere', textWrap: 'pretty' },
  people: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(auto-fill, minmax(260px, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 28,
    margin: 0,
    marginBlockStart: 12,
    paddingBlock: 6,
    paddingInline: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    listStyle: 'none',
  },
  person: { display: 'flex', minWidth: 0, minHeight: 32, alignItems: 'baseline', gap: 10 },
  name: {
    flexShrink: 0,
    padding: 0,
    fontWeight: 500,
    color: 'inherit',
    borderRadius: 4,
    outline: 'none',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 4,
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  gone: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  quiet: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  number: {
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  unit: { marginInlineStart: 'auto' },
  acts: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBlockStart: 10 },
  why: { fontSize: 13, color: tokens.mutedForeground },
  older: { display: 'flex', justifyContent: 'center', paddingBlock: 14 },
})

const ICON = {
  recorded: PlusIcon,
  imported: FileInputIcon,
  revoked: Undo2Icon,
  anew: PencilLineIcon,
} as const

function Facts({ act }: { act: ActDto }) {
  const words = useColumnWords()
  const said = fieldColumns(act.fields).flatMap((column) => {
    const value = act.cells[column.key]
    return value === undefined || value === ''
      ? []
      : [
          {
            key: column.key,
            name: column.name,
            says: <FieldCell column={column} said={value} sought="" words={words} />,
          },
        ]
  })
  const lines: readonly { key: string; name: string; says: ReactNode }[] = [
    ...said,
    ...(act.kind === 'imported' && act.whole
      ? [
          {
            key: 'file',
            name: m.office_file(),
            says: <SourceFile importId={act.id} filename={act.filename ?? ''} />,
          },
        ]
      : []),
    ...(act.reason === null
      ? []
      : [
          {
            key: 'reason',
            name: act.kind === 'revoked' ? m.office_whyRevoked() : m.office_basis(),
            says: act.reason,
          },
        ]),
    ...(act.kind === 'recorded' || act.kind === 'imported'
      ? [{ key: 'left', name: m.office_stillValid(), says: m.office_many({ count: act.left }) }]
      : []),
  ]
  return (
    <dl {...stylex.props(styles.facts)}>
      {lines.map(({ key, name, says }) => (
        <div key={key} style={{ display: 'contents' }}>
          <dt {...stylex.props(styles.factName)}>{name}</dt>
          <dd {...stylex.props(styles.factSays)}>{says}</dd>
        </div>
      ))}
    </dl>
  )
}

function Told({
  work,
  go,
  row,
  onOpen,
  onDeed,
}: {
  work: Office
  go: OfficeGo
  row: ActRow
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: OfficeDeed) => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const read = useQuery(
    query.assessment.getOfficeAct.queryOptions({
      params: { batchId: work.batch.id, actId: row.id },
    }),
  )
  const act = read.data
  const people = act?.people ?? []
  const ids = people.map(({ entryId }) => entryId)
  return (
    <div {...stylex.props(styles.more)}>
      <AsyncSection
        pending={read.isPending && !read.isError}
        error={read.isError && act === undefined ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
      >
        {act !== undefined && (
          <>
            <Facts act={act} />
            {!act.whole && (
              <p {...stylex.props(styles.why)}>
                {m.office_actOthers({ count: act.many - act.reached })}
              </p>
            )}
            {people.length > 0 && (
              <ul {...stylex.props(styles.people)}>
                {people.map((one) => (
                  <li key={one.entryId} {...stylex.props(styles.person)}>
                    <button
                      type="button"
                      onClick={() => onOpen(one.entryId, ids)}
                      {...stylex.props(
                        styles.name,
                        one.gone && act.kind !== 'revoked' && styles.gone,
                      )}
                    >
                      {one.name}
                    </button>
                    <span {...stylex.props(styles.number)}>{one.businessNo}</span>
                    <span {...stylex.props(styles.quiet, styles.unit)}>{one.unitName}</span>
                  </li>
                ))}
              </ul>
            )}
            {act.reached > people.length && (
              <span {...stylex.props(styles.quiet)}>
                {m.people_firstOf({ count: people.length, all: act.reached })}
              </span>
            )}
            <div {...stylex.props(styles.acts)}>
              {act.left > 0 && (act.kind === 'recorded' || act.kind === 'imported') && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    go.toRecords(
                      act.itemId,
                      'records',
                      { act: `${act.kind === 'recorded' ? 'record' : 'import'}:${act.id}` },
                      'push',
                    )
                  }
                >
                  {m.office_seeRecords()}
                </Button>
              )}
              {act.kind === 'imported' && act.whole && <TakeSource importId={act.id} />}
              {act.revoke.state !== 'hidden' && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={act.revoke.state === 'blocked'}
                  onClick={() => onDeed({ kind: 'revoke-act', act })}
                >
                  {act.kind === 'imported' ? m.office_revokeImport() : m.office_revokeAct()}
                </Button>
              )}
              {act.revoke.state === 'blocked' && (
                <span {...stylex.props(styles.why)}>
                  {act.whole ? whyRefused(act.revoke.reason) : m.office_whyWhole()}
                </span>
              )}
            </div>
          </>
        )}
      </AsyncSection>
    </div>
  )
}

function Line({
  work,
  go,
  row,
  open,
  onOpen,
  onDeed,
}: {
  work: Office
  go: OfficeGo
  row: ActRow
  open: boolean
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: OfficeDeed) => void
}) {
  const when = useWhen()
  const Icon = ICON[row.kind]
  const sought = work.place.table.search
  const about = actAbout(row)
  const reason = actReason(row)
  const left = actLeft(row)
  return (
    <section data-testid="office-act" data-act={row.kind} {...stylex.props(styles.one)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => go.turnAct(open ? null : row.id)}
        {...stylex.props(styles.line)}
      >
        <span aria-hidden {...stylex.props(styles.seat)}>
          <Icon {...stylex.props(styles.glyph)} />
        </span>
        <span {...stylex.props(styles.said)}>
          <span {...stylex.props(styles.first)}>
            <span {...stylex.props(styles.title)}>{actTitle(row)}</span>
            <span {...stylex.props(styles.item)}>
              <Marked text={row.itemTitle} sought={sought} />
            </span>
            {about !== '' && <span {...stylex.props(styles.about)}>{about}</span>}
          </span>
          {(reason !== null || left !== null) && (
            <span {...stylex.props(styles.under)}>
              {reason !== null && <span {...stylex.props(styles.reason)}>{reason}</span>}
              {left !== null && <span {...stylex.props(styles.left)}>{left}</span>}
            </span>
          )}
        </span>
        <span {...stylex.props(styles.when)}>
          {when.moment(Date.parse(row.at))}
          <span {...stylex.props(styles.by)}>{row.byName ?? m.records_nobody()}</span>
        </span>
        <ChevronDownIcon aria-hidden {...stylex.props(styles.fold, open && styles.turned)} />
      </button>
      {open && <Told work={work} go={go} row={row} onOpen={onOpen} onDeed={onDeed} />}
    </section>
  )
}

export function ActsPanel({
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
  const { acts, place } = work
  const failures = useLoadFailure()
  const rows = acts.data?.pages.flatMap((page) => page.items) ?? []
  const sought = place.table.search.trim() !== ''
  return (
    <AsyncSection
      pending={acts.isPending && !acts.isError}
      error={acts.isError && acts.data === undefined ? failures.of(acts.error) : null}
      retrying={acts.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void acts.refetch()}
      skeleton={<LinesWait />}
    >
      {rows.length === 0 ? (
        <NothingHere
          state={sought ? 'narrowed' : 'none'}
          title={sought ? m.mine_logNone() : m.office_noActs()}
          says={sought ? m.queue_noMatchSays() : m.office_noActsSays()}
          icon={HistoryIcon}
          onClear={go.clear}
        />
      ) : (
        <div data-testid="office-acts" {...stylex.props(styles.list)}>
          {rows.map((row) => (
            <Line
              key={row.id}
              work={work}
              go={go}
              row={row}
              open={place.actId === row.id}
              onOpen={onOpen}
              onDeed={onDeed}
            />
          ))}
          {acts.hasNextPage && (
            <div {...stylex.props(styles.older)}>
              <Button
                variant="outline"
                disabled={acts.isFetchingNextPage}
                onClick={() => void acts.fetchNextPage()}
              >
                {m.people_olderChanges()}
              </Button>
            </div>
          )}
        </div>
      )}
    </AsyncSection>
  )
}

/** the same before they are here */
function LinesWait() {
  return (
    <div aria-hidden {...stylex.props(styles.list, styles.waits)}>
      {[164, 212, 138, 188, 152, 204, 170].map((width, at) => (
        <div key={at} {...stylex.props(styles.one, waveAt(at))}>
          <div {...stylex.props(styles.line, styles.still)}>
            <span {...stylex.props(styles.seat, styles.noGlyph)}>
              <Bone w={32} h={32} round />
            </span>
            <span {...stylex.props(styles.said)}>
              <Words w={width} />
              <Words w={width * 0.7} h={9} xstyle={styles.under} />
            </span>
            <span {...stylex.props(styles.when)}>
              <Words w={104} h={9} end />
              <Words w={40} h={9} end />
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}
