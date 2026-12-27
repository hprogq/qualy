import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { points } from '@qualy/web-table/points'
import { type Statement } from '@qualy/plugin-assessment/client/round'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { SeenPlace } from '../api.ts'
import { groupsIn } from './own.ts'
import { BOX, levelRing, placeRing, scoreRing } from './rings.ts'
import * as m from '#messages'

// The ring in the middle of somebody's own result: everybody of a unit with
// themselves slid out of it, or, where no places are told, the points they
// got out of all there are.

const styles = stylex.create({
  ring: { display: 'block', flexShrink: 0, width: 212, height: 212, marginInline: -8 },
  small: { width: 188, height: 188, marginInline: 'auto', marginBlock: '10px 4px' },
  text: {
    fontVariantNumeric: 'tabular-nums',
    textAnchor: 'middle',
    fill: tokens.mutedForeground,
  },
  figure: { fontWeight: 600, letterSpacing: -1.2, fill: tokens.foreground },
  own: { fill: tokens.foreground },
  near: { fill: tokens.mutedForeground },
  ahead: { fill: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)` },
  behind: { fill: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)` },
  partly: { fill: `color-mix(in oklab, ${tokens.foreground} 50%, transparent)` },
  level: { display: 'block', width: 34, height: 34, flexShrink: 0 },
})

const MIDDLE = BOX / 2

/** what stands in the middle: a word, the figure, and what the figure is out of */
function Middle({
  above,
  figure,
  under,
  size,
}: {
  above: string
  figure: string
  under: string
  size: number
}) {
  // a long name has to fit between the two sides of the ring
  const wide = [...figure].reduce((sum, one) => sum + (one.charCodeAt(0) > 0x2e80 ? 1 : 0.6), 0)
  const fits = Math.min(size, 138 / wide)
  return (
    <>
      <text x={MIDDLE} y={98} fontSize={14.5} {...stylex.props(styles.text)}>
        {above}
      </text>
      <text
        x={MIDDLE}
        y={122 + fits * 0.36}
        fontSize={fits}
        {...stylex.props(styles.text, styles.figure)}
      >
        {figure}
      </text>
      <text x={MIDDLE} y={162} fontSize={15} {...stylex.props(styles.text)}>
        {under}
      </text>
    </>
  )
}

/** somebody of the unit, by the order of their places */
export interface Neighbour {
  readonly name: string
  readonly place: number
  readonly total: string
  readonly self: boolean
}

export function PlaceRing({
  place: { place, of, kind },
  near,
  neighbours,
  onNear,
  small = false,
}: {
  place: SeenPlace
  /** which of them the pointer is on, in the list or here */
  near: number | null
  neighbours: ReadonlyMap<number, Neighbour>
  onNear: (at: number | null) => void
  small?: boolean
}) {
  const { pieces, each } = useMemo(
    () => placeRing(place, of, [...neighbours].find(([, { self }]) => self)?.[0]),
    [place, of, neighbours],
  )
  const other = each && near !== null ? neighbours.get(near) : undefined
  return (
    <svg
      role="img"
      aria-label={m.ring_place({ kind: kind ?? 'none', place, of })}
      viewBox={`0 0 ${String(BOX)} ${String(BOX)}`}
      onMouseLeave={() => onNear(null)}
      {...stylex.props(styles.ring, small && styles.small)}
    >
      {pieces.map(({ path, part }, at) => (
        <path
          key={at}
          d={path}
          data-part={part}
          {...(each && neighbours.has(at) ? { onMouseEnter: () => onNear(at) } : {})}
          {...stylex.props(
            part === 'own' ? styles.own : each && at === near ? styles.near : styles[part],
          )}
        />
      ))}
      {other === undefined ? (
        <Middle
          above={m.ring_kind({ kind: kind ?? 'none' })}
          figure={m.figure_people({ count: place })}
          under={m.ring_of({ of })}
          size={place > 999 ? 42 : 48}
        />
      ) : (
        <Middle
          above={m.ring_at({ place: other.place })}
          figure={other.name}
          under={points(other.total)}
          size={25}
        />
      )}
    </svg>
  )
}

export function ScoreRing({ statement, small = false }: { statement: Statement; small?: boolean }) {
  const groups = groupsIn(statement)
  const total = points(statement.totalCents / 100)
  const full = statement.fullCents === null ? null : points(statement.fullCents / 100)
  return (
    <svg
      role="img"
      aria-label={m.ring_score({ total, full: full ?? 'none' })}
      viewBox={`0 0 ${String(BOX)} ${String(BOX)}`}
      {...stylex.props(styles.ring, small && styles.small)}
    >
      {scoreRing(groups).map(({ path, part }, at) => (
        <path
          key={at}
          d={path}
          {...stylex.props(
            part === 'got' ? styles.own : part === 'partly' ? styles.partly : styles.ahead,
          )}
        />
      ))}
      <Middle
        above={m.results_total()}
        figure={total}
        under={full === null ? '' : m.ring_outOf({ full })}
        size={42}
      />
    </svg>
  )
}

/** a small one beside a level: how many are ahead and behind, and where the reader is */
export function LevelRing({ place, of }: { place: number; of: number }) {
  const { ahead, behind, own } = levelRing(place, of)
  return (
    <svg aria-hidden viewBox="0 0 34 34" {...stylex.props(styles.level)}>
      {ahead !== null && <path d={ahead} {...stylex.props(styles.ahead)} />}
      {behind !== null && <path d={behind} {...stylex.props(styles.behind)} />}
      <path d={own} {...stylex.props(styles.own)} />
    </svg>
  )
}
