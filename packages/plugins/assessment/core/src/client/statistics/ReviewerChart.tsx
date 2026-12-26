import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { chanceOf, FEWEST, isRare, offBy, RARE, USUAL } from '../../statistics/limits.ts'
import type { ReviewerDto } from './dto.ts'
import { pointsApart, useWhole } from './format.ts'
import { tones } from './marks.stylex.ts'
import * as m from '#messages'

// Every reviewer of a step by how many claims they judged, and by how far the
// share they passed is from what such claims usually come to. The two bands
// are how far chance alone goes, which is less the more somebody judged.

const styles = stylex.create({
  axis: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  across: { textAlign: 'center' },
  chart: { display: 'block', width: '100%', height: 'auto' },
  outer: { fill: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.surface})` },
  inner: { fill: `color-mix(in oklab, ${tokens.foreground} 10%, ${tokens.surface})` },
  zero: { stroke: `color-mix(in oklab, ${tokens.foreground} 26%, ${tokens.surface})` },
  word: { fontSize: 11.5, fill: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  dot: {
    fill: tokens.surface,
    stroke: { default: tones.grey5, ':hover': tokens.foreground },
    strokeWidth: 2.6,
    outline: 'none',
    cursor: 'pointer',
  },
  // where there are hundreds of them, whoever is within the limits is a speck
  speck: { fill: tones.grey4, stroke: 'none', opacity: 0.7, cursor: 'pointer' },
  rare: { fill: tones.near, stroke: tones.near },
  chosen: { fill: tokens.foreground, stroke: tokens.foreground, opacity: 1 },
  name: { fontSize: 12.5, fontWeight: 600, fill: tokens.warningForeground },
})

const DESK = { wide: 680, tall: 216, left: 44, right: 16, top: 10, foot: 28 }
const PHONE = { wide: 358, tall: 196, left: 34, right: 8, top: 8, foot: 24 }
/** past so many of them each is only a speck */
const MANY = 120
const COUNTS = [20, 30, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000]
const STEPS = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2]
/** how many of those outside of the limits are named on the chart */
const NAMED = 8

export function ReviewerChart({
  reviewers,
  chosen,
  onChoose,
  compact,
}: {
  /** the ones who judged enough to be compared */
  reviewers: readonly ReviewerDto[]
  chosen: string | null
  onChoose: (userId: string) => void
  compact: boolean
}) {
  const whole = useWhole()
  const box = compact ? PHONE : DESK
  const judged = reviewers.reduce((sum, one) => sum + one.judged, 0)
  // the bands are drawn for a claim that passes as often as all of these do
  const usual = reviewers.reduce((sum, one) => sum + one.expected, 0) / Math.max(1, judged)
  const bandAt = (many: number, sure: number) =>
    chanceOf({ judged: many, variance: many * usual * (1 - usual) }, sure)
  const rare = reviewers.filter(isRare)
  const fewest = Math.max(FEWEST * 0.9, Math.min(...reviewers.map((one) => one.judged)) * 0.82)
  const most = Math.max(fewest * 1.5, ...reviewers.map((one) => one.judged)) * 1.08
  const high = Math.max(
    bandAt(fewest, RARE) * 1.05,
    ...rare.map((one) => Math.abs(offBy(one)) * 1.15),
    0.01,
  )
  const across = (many: number) =>
    box.left +
    (Math.log(many / fewest) / Math.log(most / fewest)) * (box.wide - box.left - box.right)
  const down = (off: number) =>
    box.top +
    ((high - Math.max(-high, Math.min(high, off))) / (2 * high)) * (box.tall - box.top - box.foot)
  const band = (sure: number) => {
    const side = (sign: number) =>
      Array.from({ length: 49 }, (_, at) => {
        const many = fewest * (most / fewest) ** (at / 48)
        return `${across(many).toFixed(1)} ${down(sign * bandAt(many, sure)).toFixed(1)}`
      })
    return `M${side(1).join('L')}L${side(-1).toReversed().join('L')}Z`
  }
  const step = STEPS.find((one) => high / one <= 2.6) ?? 0.5
  const crowded = reviewers.length > MANY
  const marks = [-2, -1, 0, 1, 2].map((at) => at * step).filter((at) => Math.abs(at) <= high)
  const names = namesOn(rare, { across, down, wide: box.wide })
  // whoever is outside of the limits, and the one looked at, over the others
  const drawn = reviewers.toSorted(
    (a, b) =>
      Number(isRare(a)) - Number(isRare(b)) ||
      Number(a.userId === chosen) - Number(b.userId === chosen),
  )
  return (
    <div>
      <div {...stylex.props(styles.axis)}>{m.statistics_offAxis()}</div>
      <svg
        role="group"
        aria-label={m.statistics_reviewersRate()}
        viewBox={`0 0 ${String(box.wide)} ${String(box.tall)}`}
        {...stylex.props(styles.chart)}
      >
        <path d={band(RARE)} {...stylex.props(styles.outer)} />
        <path d={band(USUAL)} {...stylex.props(styles.inner)} />
        <path
          d={`M${String(box.left)} ${down(0).toFixed(1)}H${String(box.wide - box.right)}`}
          {...stylex.props(styles.zero)}
        />
        <g aria-hidden>
          {marks.map((at) => (
            <text
              key={at}
              x={box.left - 10}
              y={down(at) + 4}
              textAnchor="end"
              {...stylex.props(styles.word)}
            >
              {markWord(at)}
            </text>
          ))}
          {COUNTS.filter((many) => many >= fewest && many <= most).map((many) => (
            <text
              key={many}
              x={across(many)}
              y={box.tall - 8}
              // the last of them stands within the chart
              textAnchor={across(many) > box.wide - box.right - 12 ? 'end' : 'middle'}
              {...stylex.props(styles.word)}
            >
              {whole(many)}
            </text>
          ))}
        </g>
        {drawn.map((one) => {
          const odd = isRare(one)
          const on = one.userId === chosen
          const says = m.statistics_reviewerSays({
            name: one.unitName === null ? one.name : `${one.name}, ${one.unitName}`,
            count: one.judged,
            off: pointsApart(offBy(one)),
          })
          return (
            <circle
              key={one.userId}
              role="button"
              tabIndex={0}
              aria-label={says}
              aria-pressed={on}
              cx={across(one.judged)}
              cy={down(offBy(one))}
              r={on ? 6.5 : odd || !crowded ? 5 : 2.6}
              onClick={() => onChoose(one.userId)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                onChoose(one.userId)
              }}
              {...stylex.props(
                crowded && !odd ? styles.speck : styles.dot,
                odd && styles.rare,
                on && styles.chosen,
              )}
            >
              <title>{says}</title>
            </circle>
          )
        })}
        <g aria-hidden>
          {names.map(({ userId, name, x, y, before }) => (
            <text
              key={userId}
              x={x}
              y={y}
              textAnchor={before ? 'end' : 'start'}
              {...stylex.props(styles.name)}
            >
              {name}
            </text>
          ))}
        </g>
      </svg>
      <div {...stylex.props(styles.axis, styles.across)}>{m.statistics_judgedAxis()}</div>
    </div>
  )
}

/** a difference along the axis: as few digits as the step between two of them has */
const markWord = (at: number): string =>
  at === 0 ? '0' : `${at > 0 ? '+' : '−'}${String(Number((Math.abs(at) * 100).toFixed(1)))}`

/** the names there is room for beside their dots, over no other dot and no other name */
const namesOn = (
  rare: readonly ReviewerDto[],
  at: {
    readonly across: (many: number) => number
    readonly down: (off: number) => number
    readonly wide: number
  },
) => {
  const placed: {
    userId: string
    name: string
    x: number
    y: number
    before: boolean
    from: number
    to: number
  }[] = []
  for (const one of rare) {
    if (placed.length === NAMED) break
    const x = at.across(one.judged)
    const y = at.down(offBy(one)) + 4
    const wide = [...one.name].reduce((sum, letter) => sum + (letter > '⺀' ? 13 : 7.5), 0)
    const before = x + wide + 14 > at.wide
    const from = before ? x - 11 - wide : x + 11
    const to = from + wide
    const covers = (other: ReviewerDto) => {
      const spot = at.across(other.judged)
      return (
        other !== one &&
        spot > from - 6 &&
        spot < to + 6 &&
        Math.abs(at.down(offBy(other)) + 4 - y) < 11
      )
    }
    if (
      placed.some((name) => from < name.to && to > name.from && Math.abs(name.y - y) < 15) ||
      rare.some(covers)
    )
      continue
    placed.push({
      userId: one.userId,
      name: one.name,
      x: before ? x - 11 : from,
      y,
      before,
      from,
      to,
    })
  }
  return placed
}
