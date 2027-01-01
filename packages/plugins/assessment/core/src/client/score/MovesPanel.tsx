import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { byDay, useDayName } from '../batch/days.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { useClockZone } from '@qualy/web-runtime/when'
import { points } from '../claims/words.ts'
import { Unreadable } from '../desk/Unreadable.tsx'
import { moveTitle, moveWords, type ScoreMove, signed } from './moves.ts'
import { page } from './page.styles.ts'
import { TotalLine } from './TotalLine.tsx'
import type { useScoreMoves } from './use-score-moves.ts'
import { MovesOutline } from './ScoreSkeleton.tsx'
import * as m from '#messages'

// How the total came about: its line, and under it every change by the day,
// the latest first - what it was about, what was done, what that added and
// what it came to. What was approved and added nothing is there as well, with
// the reason it added nothing.

const styles = stylex.create({
  line: { paddingBlockStart: 10 },
  // beside the statement its name and its line stay, and the changes go by
  top: {
    position: 'sticky',
    zIndex: 1,
    insetBlockStart: 0,
    marginInline: -10,
    paddingInline: 10,
    paddingBlockEnd: 6,
    backgroundColor: tokens.surfaceInset,
  },
  rows: { paddingBlockEnd: 32 },
  day: { marginBlockStart: 18 },
  dayName: {
    display: 'flex',
    gap: 8,
    margin: 0,
    marginBlockEnd: 3,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  row: {
    boxSizing: 'border-box',
    display: 'grid',
    width: 'calc(100% + 20px)',
    marginInline: -10,
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    columnGap: 14,
    paddingBlock: { default: 7, [breakpoints.phone]: 9 },
    paddingInline: 10,
    borderRadius: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    textAlign: 'start',
    fontVariantNumeric: 'tabular-nums',
  },
  key: {
    cursor: 'pointer',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  lit: { backgroundColor: tokens.surfaceMuted },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  by: { textAlign: 'end', fontWeight: 600 },
  none: { fontWeight: 500, color: tokens.mutedForeground },
  less: { color: tokens.danger },
  under: {
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  end: { textAlign: 'end' },
  // why it added nothing may take a second line; what it did never does
  says: { textWrap: 'var(--q-tidy-wrap)' },
  time: { marginInlineEnd: 7 },
  empty: { margin: 0, paddingBlock: 28, color: tokens.mutedForeground },
  more: { paddingBlockStart: 18, textAlign: 'center' },
  moreKey: { height: { default: 32, [breakpoints.phone]: 44 } },
})

export function MovesPanel({
  moves,
  near,
  onNear,
  onOpen,
  beside = false,
}: {
  moves: ReturnType<typeof useScoreMoves>
  /** the changes pointed at, here or on the statement */
  near: ReadonlySet<string>
  onNear: (position: string | null) => void
  onOpen: (claim: string) => void
  /** in the column at the side of the statement, which has no name yet */
  beside?: boolean
}) {
  const zone = useClockZone()
  const when = useWhen()
  const dayName = useDayName()
  const over = moves.data?.pages[0]?.points
  const line = useMemo(
    () =>
      (over ?? []).map(({ position, at, total }) => ({
        position,
        at: Date.parse(at),
        total: Number(total),
      })),
    [over],
  )
  const heading = beside && <h2 {...stylex.props(page.heading)}>{m.score_moves()}</h2>
  if (moves.data === undefined)
    return (
      <>
        {heading}
        {moves.isError ? (
          <Unreadable
            says={m.score_movesFailed()}
            again={{ retrying: moves.isFetching, retry: () => void moves.refetch() }}
          />
        ) : (
          <div aria-hidden>
            <MovesOutline />
          </div>
        )}
      </>
    )
  const rows = moves.data.pages.flatMap(({ items }) => items)
  if (rows.length === 0)
    return (
      <>
        {heading}
        <p data-testid="score-moves-none" {...stylex.props(styles.empty)}>
          {m.score_noMoves()}
        </p>
      </>
    )
  return (
    <>
      <div {...stylex.props(beside && styles.top)}>
        {heading}
        <div {...stylex.props(styles.line)}>
          <TotalLine points={line} near={near} onNear={onNear} />
        </div>
      </div>
      <div data-testid="score-moves" {...stylex.props(styles.rows)}>
        {byDay(rows, (row) => Date.parse(row.at), zone).map((day) => {
          const { name, aside } = dayName(day.at)
          return (
            <section key={day.key} data-day={day.key} {...stylex.props(styles.day)}>
              <h3 {...stylex.props(styles.dayName)}>
                {name}
                <span>{aside}</span>
              </h3>
              {day.rows.map((move) => (
                <MoveLine
                  key={move.position}
                  move={move}
                  time={when.time(Date.parse(move.at))}
                  lit={near.has(move.position)}
                  onNear={onNear}
                  onOpen={onOpen}
                />
              ))}
            </section>
          )
        })}
        {moves.hasNextPage && (
          <div {...stylex.props(styles.more)}>
            <Button
              variant="outline"
              size="sm"
              disabled={moves.isFetchingNextPage}
              onClick={() => void moves.fetchNextPage()}
              className={stylex.props(styles.moreKey).className}
            >
              {m.score_earlier()}
            </Button>
          </div>
        )}
      </div>
    </>
  )
}

function MoveLine({
  move,
  time,
  lit,
  onNear,
  onOpen,
}: {
  move: ScoreMove
  time: string
  lit: boolean
  onNear: (position: string | null) => void
  onOpen: (claim: string) => void
}) {
  const title = moveTitle(move)
  const by = Number(move.by)
  const claim = move.claims[0]?.entryId
  const said = (
    <>
      <span title={title} {...stylex.props(styles.cut)}>
        {title}
      </span>
      <span {...stylex.props(styles.by, by === 0 && styles.none, by < 0 && styles.less)}>
        {signed(move.by)}
      </span>
      <span {...stylex.props(styles.under, styles.says)}>
        <time dateTime={move.at} {...stylex.props(styles.time)}>
          {time}
        </time>
        {moveWords(move).join(m.score_join())}
      </span>
      <span {...stylex.props(styles.under, styles.end)}>{points(move.total)}</span>
    </>
  )
  const about = {
    'data-testid': 'score-move',
    'data-kind': move.kind,
    'data-lit': lit || undefined,
    onPointerEnter: () => onNear(move.position),
    onPointerLeave: () => onNear(null),
  }
  // about the paper rather than a claim, there is nothing of theirs to open
  if (claim === undefined)
    return (
      <div {...about} {...stylex.props(styles.row, lit && styles.lit)}>
        {said}
      </div>
    )
  return (
    <button
      type="button"
      {...about}
      data-claim={claim}
      onClick={() => onOpen(claim)}
      onFocus={() => onNear(move.position)}
      onBlur={() => onNear(null)}
      {...stylex.props(styles.row, styles.key, lit && styles.lit)}
    >
      {said}
    </button>
  )
}
