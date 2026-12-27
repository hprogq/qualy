import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { dayKeyOf } from '@qualy/ui/instant'
import { useClockZone } from '@qualy/web-runtime/when'
import { points } from '../claims/words.ts'
import {
  chartOf,
  clearOf,
  DAYS_AT,
  GROUND,
  type Point,
  spotAt,
  TALL,
  WIDE,
  widthOf,
} from './chart.ts'
import * as m from '#messages'

// The total after every change to it, as one line: what it began at and what
// it stands at written on it, and the change somebody points at - on it, on
// its row or on its claim - with the total it came to.

const styles = stylex.create({
  line: {
    display: 'block',
    width: '100%',
    maxWidth: 400,
    height: 'auto',
    overflow: 'visible',
    touchAction: 'pan-y',
  },
  ground: { fill: `color-mix(in oklab, ${tokens.foreground} 6%, transparent)` },
  stroke: { fill: 'none', stroke: tokens.foreground, strokeWidth: 1.7, strokeLinejoin: 'round' },
  mark: { fill: tokens.foreground },
  near: { fill: tokens.foreground },
  drop: { stroke: tokens.border, strokeWidth: 1 },
  word: { fill: tokens.mutedForeground, fontSize: 12, fontVariantNumeric: 'tabular-nums' },
  figure: {
    fill: tokens.foreground,
    fontSize: 13,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** how much room a figure or a day takes beside what it is about */
const HALF = 26

export function TotalLine({
  points: over,
  near,
  onNear,
}: {
  points: readonly Point[]
  /** the changes pointed at, wherever that is */
  near: ReadonlySet<string>
  onNear: (position: string | null) => void
}) {
  const zone = useClockZone()
  const when = useWhen()
  const chart = chartOf(
    over,
    (at) => dayKeyOf(at, zone),
    (at) => when.day(at),
  )
  if (chart === null) return null
  const { spots } = chart
  const first = spots[0]!
  const last = spots.at(-1)!
  const lit = spots.filter((spot) => near.has(spot.position))
  const said = lit.at(-1)
  const middle = (x: number) => Math.min(WIDE - HALF, Math.max(HALF, x))
  return (
    <svg
      role="img"
      data-testid="score-line"
      aria-label={m.score_chart({ from: points(first.total), to: points(last.total) })}
      viewBox={`0 0 ${String(WIDE)} ${String(TALL)}`}
      onPointerMove={(event) => {
        const { left, width } = event.currentTarget.getBoundingClientRect()
        onNear(spotAt(chart, ((event.clientX - left) / width) * WIDE).position)
      }}
      onPointerLeave={() => onNear(null)}
      {...stylex.props(styles.line)}
    >
      <path d={chart.ground} {...stylex.props(styles.ground)} />
      {said !== undefined && (
        <line x1={said.x} x2={said.x} y1={said.y} y2={GROUND} {...stylex.props(styles.drop)} />
      )}
      <path d={chart.line} {...stylex.props(styles.stroke)} />
      {chart.marked &&
        spots.map((spot) => (
          <circle
            key={spot.position}
            cx={spot.x}
            cy={spot.y}
            r={spot === last ? 3.6 : 1.9}
            {...stylex.props(styles.mark)}
          />
        ))}
      {lit.map((spot) => (
        <circle
          key={spot.position}
          data-near
          cx={spot.x}
          cy={spot.y}
          r={5}
          {...stylex.props(styles.mark, styles.near)}
        />
      ))}
      {said === undefined ? (
        <>
          <text
            x={0}
            y={clearOf(spots, 0, widthOf(points(first.total))) - 9}
            {...stylex.props(styles.word)}
          >
            {points(first.total)}
          </text>
          <text
            x={WIDE}
            y={clearOf(spots, WIDE - widthOf(points(last.total)), WIDE) - 9}
            textAnchor="end"
            {...stylex.props(styles.figure)}
          >
            {points(last.total)}
          </text>
          {chart.days.map((day) => (
            <text
              key={day.at}
              x={day.x}
              y={DAYS_AT}
              textAnchor={day.ends ? 'end' : 'start'}
              {...stylex.props(styles.word)}
            >
              {day.name}
            </text>
          ))}
        </>
      ) : (
        <>
          <text
            x={middle(said.x)}
            y={said.y - 10}
            textAnchor="middle"
            {...stylex.props(styles.figure)}
          >
            {points(said.total)}
          </text>
          <text x={middle(said.x)} y={DAYS_AT} textAnchor="middle" {...stylex.props(styles.word)}>
            {when.day(said.at)}
          </text>
        </>
      )}
    </svg>
  )
}
