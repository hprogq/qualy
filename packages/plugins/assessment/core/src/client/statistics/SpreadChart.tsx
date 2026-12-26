import { type KeyboardEvent, memo, type PointerEvent, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { entrance } from '@qualy/ui/entrance'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import { axisOf, type Column, columnsOf, type Spread } from '../../statistics/figures.ts'
import { percent, score } from './format.ts'
import { tones } from './marks.stylex.ts'
import { marksAlong, pieceFor, piecesOf, POINT_STEPS } from './pieces.ts'
import type { QuotaMoves } from './use-quota.ts'
import * as m from '#messages'

// How everybody's totals lie: a column for each few points of them, a piece of
// it for so many people, and across them the line of the quota, which is taken
// by its name or anywhere on the chart and moved along the scores, or by the
// keys.

const styles = stylex.create({
  chart: {
    position: 'relative',
    marginBlockStart: 46,
    cursor: 'ew-resize',
    touchAction: 'pan-y',
    userSelect: 'none',
  },
  columns: { display: 'flex', height: 196, alignItems: 'flex-end', gap: 2.5 },
  columnsPhone: { height: 126, gap: 2 },
  column: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexBasis: 0,
    alignSelf: 'stretch',
    flexDirection: 'column-reverse',
    gap: 2,
    filter: { default: null, ':hover': 'brightness(0.82)' },
  },
  piece: { flexShrink: 0, borderRadius: 1.5 },
  tall: (px: number) => ({ height: px }),
  inside: { backgroundColor: tones.ink },
  near: { backgroundColor: tones.near },
  outside: { backgroundColor: tones.grey2 },
  line: {
    position: 'absolute',
    top: -22,
    bottom: 22,
    width: 1.5,
    marginInlineStart: -0.75,
    backgroundColor: tokens.foreground,
    pointerEvents: 'none',
  },
  at: (left: string) => ({ insetInlineStart: left }),
  name: {
    position: 'absolute',
    top: -34,
    height: 26,
    paddingInline: 11,
    borderRadius: 13,
    transform: 'translateX(-50%)',
    fontSize: 12.5,
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    color: tokens.background,
    backgroundColor: tokens.foreground,
    outline: 'none',
    boxShadow: {
      default: 'none',
      ':focus-visible': `0 0 0 2px ${tokens.surface}, 0 0 0 4px ${tokens.focusRing}`,
    },
    cursor: 'ew-resize',
    touchAction: 'none',
  },
  scale: {
    position: 'relative',
    height: 22,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    fontSize: 12.5,
    lineHeight: '18px',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  mark: { position: 'absolute', top: 4, transform: 'translateX(-50%)' },
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 18,
    rowGap: 4,
    marginBlockStart: 8,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  key: { display: 'inline-flex', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 6, borderRadius: 1.5 },
  each: { marginInlineStart: 'auto', fontVariantNumeric: 'tabular-nums' },
  eachPhone: { marginInlineStart: 0, width: '100%' },
})

/** how tall the pieces may stand together, and how many of them */
const DESK = { tall: 176, pieces: 28, columns: 84, marks: 10 }
const PHONE = { tall: 112, pieces: 17, columns: 40, marks: 6 }

export function SpreadChart({
  spread,
  moves,
  within,
  compact,
}: {
  spread: Spread
  moves: QuotaMoves
  within: number
  compact: boolean
}) {
  const enters = useEnters()
  const room = compact ? PHONE : DESK
  const { line, people } = moves
  const cut = line?.cut ?? null
  const axis = useMemo(() => axisOf(spread, room.columns), [spread, room.columns])
  const columns = useMemo(
    () => columnsOf(spread, axis, cut === null ? null : { cut, within }),
    [spread, axis, cut, within],
  )
  const [seen, setSeen] = useState<number | null>(null)
  const grip = useRef(0)
  const most = Math.max(1, ...columns.map(countOf))
  const each = pieceFor(most, room.pieces)
  const tall = Math.max(5, Math.min(18, Math.floor(room.tall / Math.max(1, most / each)) - 2))
  const along = (total: number) => (total - axis.from) / Math.max(1, axis.to - axis.from)
  const place = cut === null ? 0 : along(cut)
  // the line's own name stays on the chart where the line is close to its end
  const edge = compact ? 0.155 : 0.06

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const down = event.type === 'pointerdown'
    if (!down && (event.buttons & 1) === 0) return
    if (down) {
      if (event.button !== 0) return
      const held = event.target instanceof Element && event.target.closest('[role=slider]') !== null
      // taken by its name, the line stays under the hand where it was taken
      grip.current = held ? event.clientX - box.left - place * box.width : 0
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // a tap may be over before anybody hears of it, and nothing is left to follow
      }
      if (held) return
    }
    const part = (event.clientX - grip.current - box.left) / Math.max(1, box.width)
    moves.toTotal(axis.from + Math.max(0, Math.min(1, part)) * (axis.to - axis.from))
  }
  const press = (event: KeyboardEvent<HTMLButtonElement>) => {
    // to the right are the higher scores, and fewer who reach them
    const by = STEPS[event.key]
    if (by === undefined) return
    event.preventDefault()
    moves.step(by)
  }
  const wide = `${score(axis.width)}`
  const read =
    seen === null || columns[seen] === undefined
      ? m.statistics_spreadEach({ count: each, width: wide })
      : m.statistics_spreadColumn({
          from: score(axis.from + seen * axis.width),
          to: score(axis.from + (seen + 1) * axis.width),
          count: countOf(columns[seen]),
        })
  return (
    <div>
      <div
        onPointerDown={move}
        onPointerMove={move}
        onPointerLeave={() => setSeen(null)}
        {...stylex.props(styles.chart)}
      >
        <div
          role="img"
          aria-label={m.statistics_spreadSays({
            count: people,
            from: score(spread.totals[0] ?? 0),
            to: score(spread.totals.at(-1) ?? 0),
          })}
          {...stylex.props(styles.columns, compact && styles.columnsPhone)}
        >
          {columns.map((column, index) => (
            <Pieces
              key={index}
              index={index}
              of={enters ? columns.length : 0}
              inside={column.inside}
              near={column.near}
              outside={column.outside}
              each={each}
              tall={tall}
              onSee={setSeen}
            />
          ))}
        </div>
        {line !== null && (
          <>
            <div
              aria-hidden
              {...stylex.props(styles.line, styles.at(`${(place * 100).toFixed(2)}%`))}
            />
            <button
              type="button"
              role="slider"
              aria-label={m.statistics_places()}
              aria-valuemin={1}
              aria-valuemax={moves.quota.by === 'places' ? people : 99}
              aria-valuenow={moves.quota.by === 'places' ? moves.places : Math.round(moves.share)}
              aria-valuetext={m.statistics_lineSays({
                cut: score(line.cut),
                share: percent(moves.share / 100, 1),
              })}
              onKeyDown={press}
              {...stylex.props(
                styles.name,
                styles.at(`${(Math.max(edge, Math.min(1 - edge, place)) * 100).toFixed(2)}%`),
              )}
            >
              {m.statistics_line({ cut: score(line.cut) })}
            </button>
          </>
        )}
        <div aria-hidden {...stylex.props(styles.scale)}>
          {marksAlong(axis.from, axis.to, room.marks, POINT_STEPS).map((mark) => (
            <span
              key={mark}
              {...stylex.props(styles.mark, styles.at(`${(along(mark) * 100).toFixed(2)}%`))}
            >
              {mark / 100}
            </span>
          ))}
        </div>
      </div>
      <div {...stylex.props(styles.legend)}>
        {(
          [
            [styles.inside, m.statistics_inside()],
            [styles.near, m.statistics_close()],
            [styles.outside, m.statistics_outside()],
          ] as const
        ).map(([tone, name]) => (
          <span key={name} {...stylex.props(styles.key)}>
            <span aria-hidden {...stylex.props(styles.swatch, tone)} />
            {name}
          </span>
        ))}
        <span {...stylex.props(styles.each, compact && styles.eachPhone)}>{read}</span>
      </div>
    </div>
  )
}

const STEPS: Readonly<Record<string, number>> = {
  ArrowRight: -1,
  ArrowUp: -1,
  ArrowLeft: 1,
  ArrowDown: 1,
  PageUp: -10,
  PageDown: 10,
}

const countOf = ({ inside, near, outside }: Column): number => inside + near + outside

/** one column: only the few the line passes over are drawn again as it moves */
const Pieces = memo(function Pieces({
  index,
  of,
  inside,
  near,
  outside,
  each,
  tall,
  onSee,
}: Column & {
  index: number
  /** how many there are, as they grow one after another; none where they are simply there */
  of: number
  each: number
  tall: number
  onSee: (index: number) => void
}) {
  return (
    <div
      onPointerEnter={() => onSee(index)}
      {...stylex.props(styles.column, of > 0 && entrance.grows(index, of))}
    >
      {(
        [
          [styles.inside, inside],
          [styles.near, near],
          [styles.outside, outside],
        ] as const
      ).flatMap(([tone, many], kind) =>
        piecesOf(many, each).map((part, at) => (
          <span
            key={`${String(kind)} ${String(at)}`}
            {...stylex.props(styles.piece, tone, styles.tall(Math.max(1.5, part * tall)))}
          />
        )),
      )}
    </div>
  )
})
