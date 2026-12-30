import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { entrance } from '@qualy/ui/entrance'
import { useArrives } from '@qualy/ui/outline'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import type { PhaseGatedCode } from '../../permission-codes.ts'
import type { FlowStage } from '../batch/flow.ts'
import { standingOf, windowsOf } from './acts.ts'
import { type RingComes, runningDown } from './running-down.ts'
import type { Scale } from './scale.ts'

// Time as it is drawn everywhere in a round: pieces of one size, dark for what
// is now, grey for what is behind and faint for what comes - along a strip, or
// round a ring that runs out.

const GREY = `color-mix(in oklab, ${tokens.foreground} 32%, transparent)`
const LATER = `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`

const styles = stylex.create({
  strip: { display: 'flex', width: '100%', alignItems: 'flex-end', gap: 2 },
  piece: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: 1.5,
    transitionProperty: 'background-color',
    transitionDuration: '300ms',
  },
  past: { backgroundColor: GREY },
  now: { backgroundColor: tokens.foreground },
  ahead: { backgroundColor: marks.ahead },
  due: { backgroundColor: marks.due },
  later: { backgroundColor: LATER },
  // open again, but not for everything
  part: {
    backgroundColor: marks.ahead,
    backgroundImage: `repeating-linear-gradient(-45deg, color-mix(in oklab, ${tokens.foreground} 34%, transparent) 0 1.5px, transparent 1.5px 3.5px)`,
  },
  ring: { position: 'relative', display: 'inline-grid', flexShrink: 0, placeItems: 'center' },
  arc: { transitionProperty: 'stroke', transitionDuration: '300ms' },
  left: { stroke: tokens.foreground },
  spent: { stroke: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)` },
  running: { stroke: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)` },
  over: { stroke: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)` },
  dueArc: { stroke: marks.due },
  middle: {
    position: 'absolute',
    inset: 0,
    display: 'grid',
    placeItems: 'center',
    fontVariantNumeric: 'tabular-nums',
  },
})

const tall = (height: number) => ({ height })

/** the whole round, with a taller piece where each stage begins */
export function RoundStrip({
  scale,
  low,
  high,
  xstyle,
}: {
  scale: Scale
  /** how tall a piece is, and one a stage begins at */
  low: number
  high: number
  xstyle?: StyleXStyles
}) {
  const enters = useEnters()
  // the outline of the front page has it already, and it is not drawn twice
  const arrives = useArrives()
  return (
    <span
      aria-hidden
      data-slot="round-strip"
      style={tall(high)}
      {...stylex.props(styles.strip, enters && !arrives && entrance.drawn, xstyle)}
    >
      {scale.pieces.map(({ tone, begins }, piece) => (
        <span
          key={piece}
          data-tone={tone}
          style={tall(begins ? high : low)}
          {...stylex.props(styles.piece, styles[tone])}
        />
      ))}
    </span>
  )
}

/** when one act is open, along the same strip */
export function ActStrip({
  scale,
  code,
  stages,
  now,
  height,
}: {
  scale: Scale
  code: PhaseGatedCode
  stages: readonly FlowStage[]
  now: number
  height: number
}) {
  const windows = windowsOf(code, stages).flatMap((one) =>
    one.from === null
      ? []
      : [
          {
            ...one,
            seat: scale.seat(one.from),
            // up to the piece the next stage begins at; as far as today while nobody has said
            end: Math.max(
              scale.seat(one.from) + 1,
              one.until === null ? scale.today + 1 : scale.seat(one.until),
            ),
          },
        ],
  )
  const { kind, here } = standingOf(code, stages, now)
  return (
    <span aria-hidden data-slot="act-strip" style={tall(height)} {...stylex.props(styles.strip)}>
      {scale.pieces.map((_, piece) => {
        const at = windows.find((one) => one.seat <= piece && piece < one.end)
        const tone =
          at === undefined
            ? 'ahead'
            : here !== undefined && at.first === here.first && piece >= scale.today
              ? kind === 'soon' || kind === 'last'
                ? 'due'
                : 'now'
              : piece < scale.today
                ? 'past'
                : at.only === null
                  ? 'later'
                  : 'part'
        return (
          <span
            key={piece}
            data-tone={tone}
            style={tall(height)}
            {...stylex.props(styles.piece, styles[tone])}
          />
        )
      })}
    </span>
  )
}

/** a ring of pieces that runs out: dark is what is left */
export function LeftRing({
  size,
  weight,
  pieces,
  full,
  due = false,
  still = 'running',
  comes = false,
  drawn,
  children,
}: {
  size: number
  weight: number
  pieces: number
  /** what is left of it, from 0 to 1; null for what has no end */
  full: number | null
  due?: boolean
  /** where nothing of it runs out, all of it is of one tone: it goes on, it is over, or it has not begun */
  still?: 'running' | 'over' | 'spent'
  /** it is come to, and runs down to what is left before its reader's eyes, or fills where a faint one stood */
  comes?: RingComes
  /** how large it is drawn, where the page has a say in that */
  drawn?: StyleXStyles
  /** what stands in the middle, where there is room */
  children?: ReactNode
}) {
  const radius = (size - weight) / 2
  const around = 2 * Math.PI * radius
  const each = around / pieces
  const gone =
    full === null ? 0 : Math.min(pieces - 1, Math.floor((1 - Math.max(0, full)) * pieces + 1e-6))
  return (
    <span aria-hidden data-slot="left-ring" {...stylex.props(styles.ring)}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${String(size)} ${String(size)}`}
        fill="none"
        data-gone={full === null ? '' : gone}
        {...stylex.props(drawn)}
      >
        {Array.from({ length: pieces }, (_, piece) => (
          <circle
            key={piece}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={weight}
            strokeDasharray={`${(each * 0.68).toFixed(2)} ${around.toFixed(2)}`}
            transform={`rotate(${((piece + 0.16) * (360 / pieces) - 90).toFixed(2)} ${String(size / 2)} ${String(size / 2)})`}
            {...stylex.props(
              styles.arc,
              full === null
                ? styles[still]
                : piece < gone
                  ? styles.spent
                  : due
                    ? styles.dueArc
                    : styles.left,
              still !== 'spent' &&
                runningDown(piece, {
                  from: comes,
                  gone: full === null ? null : gone,
                  pieces,
                  isDue: due,
                }),
            )}
          />
        ))}
      </svg>
      {children !== undefined && <span {...stylex.props(styles.middle)}>{children}</span>}
    </span>
  )
}
