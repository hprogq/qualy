import { useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { scrollMotion } from '../pointer.ts'
import type { Paper } from './papers.ts'
import { showPaper } from './show-paper.ts'
import * as m from '#messages'

// The papers by their numbers, and the one that is being read marked. The
// mark goes over to the next one as the papers go by under it: there is one
// of it, so it takes a new way from wherever it is when a key sends it past
// several. Every number is as wide as the next, and where the mark belongs is
// known before anything is measured.

const WIDTH = 30
const GAP = 2
/** what stands around the numbers, for the edge of the mark to be drawn in */
const ROOM = 10

const STILL = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  numbers: {
    display: 'flex',
    minWidth: 0,
    height: 46,
    flexShrink: 1,
    alignItems: 'center',
    marginInlineStart: -12 - ROOM + 4,
    marginInlineEnd: -ROOM,
    paddingInline: ROOM,
    overflowX: 'auto',
    overflowY: 'hidden',
    overscrollBehaviorX: 'contain',
    // with no bar under them: it would take its height from the numbers
    scrollbarWidth: 'none',
    '::-webkit-scrollbar': { display: 'none' },
    // more of them go on past either end, and are seen to
    maskImage: `linear-gradient(to right, transparent, black ${String(ROOM)}px, black calc(100% - ${String(ROOM)}px), transparent)`,
  },
  row: { position: 'relative', display: 'flex', flexShrink: 0, gap: GAP },
  mark: {
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: 0,
    width: WIDTH,
    borderRadius: 8,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
    pointerEvents: 'none',
    transitionProperty: { default: 'translate', [STILL]: 'none' },
    transitionDuration: '240ms',
    transitionTimingFunction: 'cubic-bezier(0.3, 0.8, 0.2, 1)',
  },
  at: (n: number) => ({ translate: `${String((n - 1) * (WIDTH + GAP))}px 0` }),
  number: {
    position: 'relative',
    width: WIDTH,
    height: 30,
    flexShrink: 0,
    padding: 0,
    borderRadius: 8,
    fontSize: 13,
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  numberOn: { fontWeight: 600, color: tokens.foreground },
})

export function PaperNumbers({
  papers,
  reading,
}: {
  papers: readonly Paper[]
  /** the number of the one that is being read */
  reading: number
}) {
  const own = useRef<HTMLDivElement | null>(null)
  // the marked one stays in sight, with some of its neighbours
  useEffect(() => {
    const strip = own.current
    if (strip === null || strip.scrollWidth <= strip.clientWidth) return
    const from = (reading - 1) * (WIDTH + GAP)
    const [left, right] = [strip.scrollLeft, strip.scrollLeft + strip.clientWidth - 2 * ROOM]
    if (from >= left + WIDTH && from + WIDTH <= right - WIDTH) return
    strip.scrollTo({
      left: from - (strip.clientWidth - 2 * ROOM - WIDTH) / 2,
      behavior: scrollMotion(),
    })
  }, [reading])
  return (
    <div ref={own} data-testid="paper-numbers" {...stylex.props(styles.numbers)}>
      <div {...stylex.props(styles.row)}>
        <span aria-hidden {...stylex.props(styles.mark, styles.at(reading))} />
        {papers.map(({ n }) => (
          <button
            key={n}
            type="button"
            aria-label={m.bench_toPaper({ n })}
            aria-current={n === reading || undefined}
            onClick={() => showPaper(n)}
            {...stylex.props(styles.number, n === reading && styles.numberOn)}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  )
}
