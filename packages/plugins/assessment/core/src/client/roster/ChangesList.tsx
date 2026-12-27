import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, HistoryIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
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
import { CHANGE_ICON, changeAbout, changeTitle } from './change-words.ts'
import { numbersListed } from './numbers-listed.ts'
import { changesRead } from './reads.ts'
import type { RosterGo } from './use-roster-go.ts'
import type { ChangeRow, Roster } from './use-roster.ts'
import * as m from '#messages'

// Everything that was done to the roster, a line for each time: how many
// people it was about, how or why, when and by whom. A line opens to the
// people themselves.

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
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    alignItems: { default: 'center', [breakpoints.phone]: 'baseline' },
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
    display: { default: 'grid', [breakpoints.phone]: 'none' },
    width: 32,
    height: 32,
    placeItems: 'center',
    borderRadius: '50%',
    backgroundColor: tokens.surfaceMuted,
  },
  glyph: { width: 15, height: 15 },
  said: { minWidth: 0 },
  title: { fontWeight: 600 },
  about: { marginInlineStart: 10, color: tokens.surfaceMutedForeground, overflowWrap: 'anywhere' },
  names: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  when: {
    fontSize: 13,
    lineHeight: '20px',
    textAlign: 'end',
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
  people: {
    paddingBlockStart: 2,
    paddingBlockEnd: 16,
    paddingInlineStart: { default: 54, [breakpoints.phone]: 8 },
    paddingInlineEnd: 8,
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(auto-fill, minmax(250px, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 24,
    rowGap: 2,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  person: { display: 'flex', minWidth: 0, minHeight: 28, alignItems: 'baseline', gap: 8 },
  name: { flexShrink: 0 },
  quiet: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  foot: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBlockStart: 10 },
  more: { display: 'flex', justifyContent: 'center', paddingBlock: 14 },
  still: { cursor: 'default', backgroundColor: 'transparent' },
  noGlyph: { backgroundColor: 'transparent' },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

function People({ work, go, row }: { work: Roster; go: RosterGo; row: ChangeRow }) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const { params, query: sought } = changesRead(work.batch.id, work.place)
  const read = useQuery(
    query.assessment.getRosterChange.queryOptions({
      params: { ...params, changeId: row.id },
      query: sought,
    }),
  )
  const people = read.data?.people ?? []
  // whoever is on the roster still can be looked at there, by their numbers
  const numbers = numbersListed(
    people.flatMap(({ onRoster, businessNo }) =>
      onRoster && businessNo !== null ? [businessNo] : [],
    ),
  )
  return (
    <div {...stylex.props(styles.people)}>
      <AsyncSection
        pending={read.isPending && !read.isError}
        error={read.isError && read.data === undefined ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
      >
        <ul {...stylex.props(styles.grid)}>
          {people.map((one) => (
            <li key={one.participantId} {...stylex.props(styles.person)}>
              <span {...stylex.props(styles.name)}>{one.name}</span>
              <span {...stylex.props(styles.quiet)}>{one.businessNo}</span>
              <span {...stylex.props(styles.quiet)}>{one.unitName}</span>
            </li>
          ))}
        </ul>
        <div {...stylex.props(styles.foot)}>
          {read.data !== undefined && read.data.many > people.length && (
            <span {...stylex.props(styles.quiet)}>
              {m.people_firstOf({ count: people.length, all: read.data.many })}
            </span>
          )}
          {numbers.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => go.toNumbers(numbers)}>
              {m.people_seeOnRoster()}
            </Button>
          )}
        </div>
      </AsyncSection>
    </div>
  )
}

function Line({
  work,
  go,
  row,
  open,
  onTurn,
}: {
  work: Roster
  go: RosterGo
  row: ChangeRow
  open: boolean
  onTurn: () => void
}) {
  const when = useWhen()
  const listed = useList()
  const Icon = CHANGE_ICON[row.kind]
  const about = changeAbout(row, listed)
  const names: ReactNode =
    row.people.length === 0
      ? null
      : row.many > row.people.length
        ? m.people_andOthers({ names: listed(row.people.map(({ name }) => name)), count: row.many })
        : listed(row.people.map(({ name }) => name))
  return (
    <section data-testid="roster-change" data-change={row.kind} {...stylex.props(styles.one)}>
      <button type="button" aria-expanded={open} onClick={onTurn} {...stylex.props(styles.line)}>
        <span aria-hidden {...stylex.props(styles.seat)}>
          <Icon {...stylex.props(styles.glyph)} />
        </span>
        <span {...stylex.props(styles.said)}>
          <span {...stylex.props(styles.title)}>{changeTitle(row)}</span>
          {about !== null && <span {...stylex.props(styles.about)}>{about}</span>}
          {/* whoever is listed under it need not be named on it as well */}
          {!open && names !== null && <span {...stylex.props(styles.names)}>{names}</span>}
        </span>
        <span {...stylex.props(styles.when)}>
          {when.moment(Date.parse(row.at))}
          <span {...stylex.props(styles.by)}>{row.byName ?? m.records_nobody()}</span>
        </span>
        <ChevronDownIcon aria-hidden {...stylex.props(styles.fold, open && styles.turned)} />
      </button>
      {open && <People work={work} go={go} row={row} />}
    </section>
  )
}

export function ChangesList({ work, go }: { work: Roster; go: RosterGo }) {
  const { changes, place } = work
  const failures = useLoadFailure()
  const [open, setOpen] = useState<string | null>(null)
  const rows = changes.data?.pages.flatMap((page) => page.items) ?? []
  const sought = place.table.search.trim() !== '' || place.table.unitId !== null
  return (
    <AsyncSection
      pending={changes.isPending && !changes.isError}
      error={changes.isError && changes.data === undefined ? failures.of(changes.error) : null}
      retrying={changes.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void changes.refetch()}
      skeleton={<LinesWait />}
    >
      {rows.length === 0 ? (
        <NothingHere
          state={sought ? 'narrowed' : 'none'}
          title={sought ? m.mine_logNone() : m.people_noChanges()}
          says={sought ? m.queue_noMatchSays() : m.people_noChangesSays()}
          icon={HistoryIcon}
          onClear={go.clear}
        />
      ) : (
        <div data-testid="roster-changes" {...stylex.props(styles.list)}>
          {rows.map((row) => (
            <Line
              key={row.id}
              work={work}
              go={go}
              row={row}
              open={open === row.id}
              onTurn={() => setOpen(open === row.id ? null : row.id)}
            />
          ))}
          {changes.hasNextPage && (
            <div {...stylex.props(styles.more)}>
              <Button
                variant="outline"
                disabled={changes.isFetchingNextPage}
                onClick={() => void changes.fetchNextPage()}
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
              <Words w={width * 0.7} h={9} xstyle={styles.names} />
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
