import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { RoundSort } from '../../../review/round-sorts.ts'
import { allotted } from '../../table/drawing.ts'
import type { SortPart } from './sort-parts.ts'
import { SORT_TONE, SORT_WORD } from './sorts.ts'
import * as m from '#messages'

// The day's work on one line: what was dealt with today, then what still
// waits by the sort of round it is in. Each is a key that narrows the list,
// and one strip under them all says how they lie to one another.

const styles = stylex.create({
  keys: {
    display: 'flex',
    minWidth: 0,
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    alignItems: 'center',
    columnGap: { default: 6, [breakpoints.phone]: 4 },
    rowGap: 2,
    marginInline: { default: -8, [breakpoints.phone]: 0 },
    paddingInline: { default: 0, [breakpoints.phone]: 8 },
    overflowX: { default: 'visible', [breakpoints.phone]: 'auto' },
    scrollbarWidth: 'none',
  },
  key: {
    display: 'inline-flex',
    height: { default: 28, [breakpoints.phone]: 44 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 7,
    paddingInline: 8,
    borderRadius: 7,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyOn: { backgroundColor: tokens.surfaceMuted },
  dot: { width: 9, height: 9, flexShrink: 0, borderRadius: 2 },
  many: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  strip: {
    display: 'flex',
    height: 14,
    alignItems: 'flex-end',
    gap: { default: 3, [breakpoints.phone]: 2.5 },
    marginInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
  },
  piece: {
    height: 10,
    minWidth: 1,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: 1.5,
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  // the first of each, so two of one colour side by side are still two
  begins: { height: 14 },
  faded: { opacity: 0.25 },
  settled: { backgroundColor: marks.settled },
  ink: { backgroundColor: tokens.foreground },
  past: { backgroundColor: marks.past },
  faint: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)` },
  due: { backgroundColor: marks.due },
  none: { backgroundColor: marks.ahead },
})

/** the mark of a sort, wherever a claim's is told */
export function SortDot({ sort }: { sort: RoundSort }) {
  return <span aria-hidden {...stylex.props(styles.dot, styles[SORT_TONE[sort]])} />
}

export function SortKeys({
  parts,
  chosen,
  onToday,
  onToggle,
}: {
  parts: readonly SortPart[]
  chosen: readonly RoundSort[]
  onToday: () => void
  onToggle: (sort: RoundSort) => void
}) {
  return (
    <div role="group" aria-label={m.queue_bySort()} {...stylex.props(styles.keys)}>
      {parts.map(({ key, tone, many }) => {
        const words = (
          <>
            <span aria-hidden {...stylex.props(styles.dot, styles[tone])} />
            {(key === 'today' ? m.queue_today : SORT_WORD[key])()}
            <span {...stylex.props(styles.many)}>{m.queue_many({ count: many })}</span>
          </>
        )
        return key === 'today' ? (
          <button
            key={key}
            type="button"
            data-testid="judged-today"
            onClick={onToday}
            {...stylex.props(styles.key)}
          >
            {words}
          </button>
        ) : (
          <button
            key={key}
            type="button"
            aria-pressed={chosen.includes(key)}
            data-sort={key}
            onClick={() => onToggle(key)}
            {...stylex.props(styles.key, chosen.includes(key) && styles.keyOn)}
          >
            {words}
          </button>
        )
      })}
    </div>
  )
}

export function SortStrip({
  parts,
  chosen,
  pieces = 84,
}: {
  parts: readonly SortPart[]
  chosen: readonly RoundSort[]
  pieces?: number
}) {
  const given = allotted(
    parts.map(({ many }) => many),
    pieces,
  )
  const drawn = parts.flatMap((part, at) =>
    Array.from({ length: given[at]! }, (_, index) => ({ ...part, first: index === 0 })),
  )
  return (
    <div aria-hidden {...stylex.props(styles.strip)}>
      {drawn.length === 0
        ? Array.from({ length: pieces }, (_, at) => (
            <span key={at} {...stylex.props(styles.piece, styles.none)} />
          ))
        : drawn.map(({ key, tone, first }, at) => (
            <span
              key={at}
              {...stylex.props(
                styles.piece,
                styles[tone],
                first && styles.begins,
                chosen.length > 0 && key !== 'today' && !chosen.includes(key) && styles.faded,
              )}
            />
          ))}
    </div>
  )
}
