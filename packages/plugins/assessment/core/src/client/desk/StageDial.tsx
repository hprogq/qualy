import type { Ref } from 'react'
import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type RingComes, runningDown } from '../times/running-down.ts'

// How much of the stage in force is left, as a dial of pieces: dark is what
// is left of it. A stage nobody has set an end to has none to run out: its
// dial is all of one tone, and says how long it has been going on.

const PIECES = 48
const RADIUS = 95
const AROUND = 2 * Math.PI * RADIUS
const EACH = AROUND / PIECES

const styles = stylex.create({
  dial: { display: 'block', flexShrink: 0 },
  left: { stroke: tokens.foreground },
  spent: { stroke: marks.ahead },
  due: { stroke: marks.due },
  running: { stroke: `color-mix(in oklab, ${tokens.foreground} 27%, transparent)` },
  above: { fontSize: 21, fill: tokens.mutedForeground },
  big: { fontSize: 37, fontWeight: 600, fill: tokens.foreground, letterSpacing: '-0.02em' },
  small: { fontSize: 21, fill: tokens.surfaceMutedForeground },
})

export function StageDial({
  spent,
  due = false,
  above,
  big,
  small,
  label,
  size,
  comes = false,
  ref,
}: {
  /** how much of it has gone, from 0 to 1; null where it has no end */
  spent: number | null
  /** little of it is left */
  due?: boolean
  above: string
  big: string
  small: string | null
  label: string
  size: number
  /** it is come to, and runs down to what is left before its reader's eyes, or fills where a faint one stood */
  comes?: RingComes
  ref?: Ref<SVGSVGElement>
}) {
  const gone = spent === null ? 0 : Math.min(PIECES - 1, Math.floor(spent * PIECES))
  return (
    <svg
      ref={ref}
      viewBox="0 0 252 252"
      width={size}
      height={size}
      fill="none"
      role="img"
      aria-label={label}
      data-testid="stage-dial"
      data-spent={spent === null ? '' : spent.toFixed(3)}
      {...stylex.props(styles.dial)}
    >
      {Array.from({ length: PIECES }, (_, piece) => (
        <circle
          key={piece}
          cx={126}
          cy={126}
          r={RADIUS}
          strokeWidth={30}
          strokeDasharray={`${(EACH * 0.7).toFixed(2)} ${AROUND.toFixed(2)}`}
          transform={`rotate(${((piece + 0.15) * (360 / PIECES) - 90).toFixed(2)} 126 126)`}
          {...stylex.props(
            spent === null
              ? styles.running
              : piece < gone
                ? styles.spent
                : due
                  ? styles.due
                  : styles.left,
            runningDown(piece, {
              from: comes,
              gone: spent === null ? null : gone,
              pieces: PIECES,
              isDue: due,
            }),
          )}
        />
      ))}
      <text
        x={126}
        y={small === null ? 108 : 94}
        textAnchor="middle"
        {...stylex.props(styles.above)}
      >
        {above}
      </text>
      <text
        x={126}
        y={small === null ? 146 : 132}
        textAnchor="middle"
        {...stylex.props(styles.big)}
      >
        {big}
      </text>
      {small !== null && (
        <text x={126} y={162} textAnchor="middle" {...stylex.props(styles.small)}>
          {small}
        </text>
      )}
    </svg>
  )
}
