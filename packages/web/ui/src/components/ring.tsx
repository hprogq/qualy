import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { marks } from '../theme/marks.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// How far along one thing is, as a ring of pieces: a piece for each step it
// goes through, told apart by what became of that step. The product's own
// mark is such a ring.
//
// However many steps there are the ring stays one size and its pieces get
// shorter, so a list of them lines up; at the small sizes it stands in for a
// status word, and what it means is said by the words beside it or by its
// label, never by colour alone.

export type RingTone = 'settled' | 'ink' | 'due' | 'past' | 'ahead'

/** what stands in the middle of the ring */
export type RingMark = 'check' | 'cross' | 'due'

const styles = stylex.create({
  ring: { display: 'block', flexShrink: 0, overflow: 'visible' },
  settled: { stroke: marks.settled },
  ink: { stroke: tokens.foreground },
  due: { stroke: marks.due },
  past: { stroke: marks.past },
  ahead: { stroke: marks.ahead },
  check: { stroke: marks.settled },
  cross: { stroke: tokens.surfaceMutedForeground },
  dueMark: { stroke: tokens.warningForeground },
  words: {
    fill: tokens.foreground,
    fontSize: 14,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** the two sizes it is drawn in: beside a line of text, and at the head of what it is about */
const SHAPE = {
  small: { box: 20, radius: 7.9, weight: 3.1, faint: 1.5, gap: 2.4, most: 0.4 },
  large: { box: 60, radius: 24.5, weight: 8, faint: 2.5, gap: 5, most: 0.34 },
} as const

const MARK = {
  small: {
    check: 'M7.3 10.2l1.9 1.9 3.6-4',
    cross: 'M8.2 8.2l3.6 3.6M11.8 8.2l-3.6 3.6',
    due: 'M10 7.3v3.1M10 12.7h.01',
  },
  large: {
    check: 'M22.5 30.6l5 5 10-10.8',
    cross: 'M24.5 24.5l11 11M35.5 24.5l-11 11',
    due: 'M30 22.5v9M30 37.3h.01',
  },
} as const

/** what has no steps yet: a thin line of dashes, so nothing reads as done or to come */
const FAINT = { small: 9, large: 12 } as const

/** one part of a whole, as an arc of its ring */
export interface RingShare {
  /** how much of the whole it makes up */
  readonly weight: number
  /** how far it was reached, from 0 to 1 */
  readonly full: number
}

/**
 * A whole made up of parts that weigh differently, as a large ring: an arc
 * for each as long as it weighs, filled as far as it was reached.
 */
export function ShareRing({
  shares,
  size,
  label,
  xstyle,
}: {
  shares: readonly RingShare[]
  size: number
  label?: string | undefined
  xstyle?: StyleXStyles
}) {
  const { box, radius, weight, gap: widest, most } = SHAPE.large
  const drawn = shares.filter((share) => share.weight > 0)
  const whole = drawn.reduce((sum, share) => sum + share.weight, 0)
  const around = 2 * Math.PI * radius
  const least = Math.min(...drawn.map((share) => (share.weight / whole) * around))
  // the gaps between many never eat the shortest of the arcs
  const gap = drawn.length <= 1 ? 0 : Math.min(widest, least * most)
  let turned = 0
  const arcs = drawn.map((share) => {
    const from = turned
    const long = (share.weight / whole) * around
    turned += long
    return { from, long: long - gap, full: Math.min(1, Math.max(0, share.full)) }
  })
  const arc = (from: number, long: number, tone: 'ink' | 'ahead', key: string) => (
    <circle
      key={key}
      data-tone={tone}
      cx={box / 2}
      cy={box / 2}
      r={radius}
      strokeWidth={weight}
      strokeDasharray={`${long.toFixed(2)} ${around.toFixed(2)}`}
      transform={`rotate(${(((from + gap / 2) / around) * 360 - 90).toFixed(1)} ${String(box / 2)} ${String(box / 2)})`}
      {...stylex.props(styles[tone])}
    />
  )
  return (
    <svg
      data-slot="ring"
      viewBox={`0 0 ${String(box)} ${String(box)}`}
      width={size}
      height={size}
      fill="none"
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      {...stylex.props(styles.ring, xstyle)}
    >
      {drawn.length === 0
        ? arc(0, around, 'ahead', 'whole')
        : arcs.flatMap(({ from, long, full }, at) => [
            arc(from, long, 'ahead', `${String(at)}:held`),
            ...(full === 0 ? [] : [arc(from, long * full, 'ink', `${String(at)}:full`)]),
          ])}
    </svg>
  )
}

/**
 * How much of one thing there is already, beside its name: a small ring filled
 * as far, and closed with a tick once nothing is left.
 */
export function CoverRing({ full, size }: { full: number; size: number }) {
  if (full >= 1) return <Ring size={size} pieces={['settled']} mark="check" />
  const { box, radius, weight } = SHAPE.small
  const around = 2 * Math.PI * radius
  const arc = (long: number, tone: 'settled' | 'ahead') => (
    <circle
      data-tone={tone}
      cx={box / 2}
      cy={box / 2}
      r={radius}
      strokeWidth={weight}
      strokeDasharray={`${long.toFixed(2)} ${around.toFixed(2)}`}
      transform={`rotate(-90 ${String(box / 2)} ${String(box / 2)})`}
      {...stylex.props(styles[tone])}
    />
  )
  return (
    <svg
      data-slot="ring"
      viewBox={`0 0 ${String(box)} ${String(box)}`}
      width={size}
      height={size}
      fill="none"
      aria-hidden
      {...stylex.props(styles.ring)}
    >
      {arc(around, 'ahead')}
      {full > 0 && arc(around * Math.max(0.04, full), 'settled')}
    </svg>
  )
}

export function Ring({
  pieces,
  size,
  mark,
  words,
  label,
  faint = false,
  xstyle,
}: {
  /** a tone for each step, in the order they are gone through */
  pieces: readonly RingTone[]
  /** how wide it is drawn, in pixels; from 40 up it takes the large shape */
  size: number
  mark?: RingMark | undefined
  /** a few characters in the middle instead of a mark; only the large one has room */
  words?: ReactNode
  /** what it says, for a reader who cannot see it; none where the words beside it say it */
  label?: string | undefined
  /** not begun: dashes instead of pieces */
  faint?: boolean
  xstyle?: StyleXStyles
}) {
  const shape = size >= 40 ? 'large' : 'small'
  const { box, radius, weight, gap: widest, most, faint: thin } = SHAPE[shape]
  const drawn: readonly RingTone[] = faint
    ? Array.from({ length: FAINT[shape] }, () => 'past' as const)
    : pieces
  const around = 2 * Math.PI * radius
  const each = around / Math.max(1, drawn.length)
  // one step is a whole ring; the gaps between many never eat the pieces
  const gap = drawn.length <= 1 ? 0 : Math.min(widest, each * most)
  return (
    <svg
      data-slot="ring"
      viewBox={`0 0 ${String(box)} ${String(box)}`}
      width={size}
      height={size}
      fill="none"
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      {...stylex.props(styles.ring, xstyle)}
    >
      {drawn.map((tone, index) => (
        <circle
          key={index}
          data-tone={faint ? 'faint' : tone}
          cx={box / 2}
          cy={box / 2}
          r={radius}
          strokeWidth={faint ? thin : weight}
          strokeDasharray={`${(each - gap).toFixed(2)} ${around.toFixed(2)}`}
          transform={`rotate(${(
            (index * 360) / drawn.length -
            90 +
            (gap / 2 / around) * 360
          ).toFixed(1)} ${String(box / 2)} ${String(box / 2)})`}
          {...stylex.props(styles[tone])}
        />
      ))}
      {mark !== undefined && (
        <path
          d={MARK[shape][mark]}
          strokeWidth={shape === 'large' ? 2.6 : 1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          {...stylex.props(mark === 'due' ? styles.dueMark : styles[mark])}
        />
      )}
      {words !== undefined && (
        <text
          x={box / 2}
          y={box / 2}
          textAnchor="middle"
          dominantBaseline="central"
          {...stylex.props(styles.words)}
        >
          {words}
        </text>
      )}
    </svg>
  )
}
