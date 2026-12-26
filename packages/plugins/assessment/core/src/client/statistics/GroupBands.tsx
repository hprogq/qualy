import { useLayoutEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { percent } from './format.ts'
import { tones } from './marks.stylex.ts'
import { shareOut } from './pieces.ts'
import * as m from '#messages'

// What the groups weigh on paper, over how much of the difference between
// people each of them makes: two rows of the same cells, one group after
// another in both.

const styles = stylex.create({
  bands: { marginBlockStart: 10 },
  band: { display: 'flex', height: 46, alignItems: 'flex-end', gap: 16 },
  bandPhone: { height: 'auto', flexDirection: 'column', alignItems: 'stretch', gap: 2 },
  name: {
    flexShrink: 0,
    width: 92,
    fontSize: 13,
    lineHeight: '16px',
    color: tokens.mutedForeground,
  },
  namePhone: { width: 'auto', marginBlockStart: 10 },
  line: { position: 'relative', height: 46, minWidth: 0, flexGrow: 1 },
  linePhone: { flexGrow: 0 },
  label: {
    position: 'absolute',
    top: 4,
    fontSize: 12.5,
    lineHeight: '18px',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  labelOn: { fontWeight: 600, color: tokens.foreground },
  at: (left: string) => ({ insetInlineStart: left }),
  cells: {
    position: 'absolute',
    insetInline: 0,
    bottom: 0,
    display: 'flex',
    height: 16,
    alignItems: 'flex-end',
    gap: 3,
  },
  cellsPhone: { gap: 2 },
  cell: {
    height: 11,
    minWidth: 1,
    flexGrow: 1,
    flexBasis: 0,
    borderRadius: 1.5,
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
  },
  // each group begins with a taller one
  first: { height: 16 },
  shade0: { backgroundColor: tones.grey6 },
  shade1: { backgroundColor: tones.grey4 },
  shade2: { backgroundColor: tones.grey2 },
  shade3: { backgroundColor: tones.grey1 },
  shadeMany0: { backgroundColor: tones.grey5 },
  shadeMany1: { backgroundColor: tones.grey2 },
  shadeMany2: { backgroundColor: tones.grey4 },
  shadeMany3: { backgroundColor: tones.grey1 },
  on: { backgroundColor: tones.ink },
  off: { backgroundColor: tones.bare },
})

const FEW = [styles.shade0, styles.shade1, styles.shade2, styles.shade3] as const
const MANY = [styles.shadeMany0, styles.shadeMany1, styles.shadeMany2, styles.shadeMany3] as const

const CELLS = 84
const CELLS_PHONE = 48

export interface BandGroup {
  readonly id: string
  readonly name: string
  /** its part of what there is to be had, and of the difference it makes */
  readonly weight: number
  readonly part: number
}

export function GroupBands({
  groups,
  capped,
  seen,
  onSee,
  compact,
}: {
  groups: readonly BandGroup[]
  /** every one of them has a limit, so what they weigh is what they can give */
  capped: boolean
  /** the group the pointer is on, here or in the table */
  seen: string | null
  onSee: (id: string) => void
  compact: boolean
}) {
  return (
    <div {...stylex.props(styles.bands)}>
      <Band
        name={capped ? m.statistics_weight() : m.statistics_weightGiven()}
        parts={groups.map(({ id, name, weight }) => ({ id, name, part: weight }))}
        seen={seen}
        onSee={onSee}
        compact={compact}
      />
      <Band
        name={m.statistics_part()}
        parts={groups.map(({ id, name, part }) => ({ id, name, part }))}
        seen={seen}
        onSee={onSee}
        compact={compact}
      />
    </div>
  )
}

interface Part {
  readonly id: string
  readonly name: string
  readonly part: number
}

/** a letter of this size, and a Chinese character */
const widthOf = (text: string): number =>
  [...text].reduce((sum, one) => sum + (one > '⺀' ? 12.6 : 7.3), 6)

interface Named {
  readonly id: string
  /** where its part begins and ends */
  readonly at: number
  readonly end: number
  readonly wide: number
  readonly part: number
}

/** between two names */
const APART = 10

/**
 * Where the names stand: over the start of their own part where there is
 * room, moved along it where the one before is in the way or the line ends.
 * One that would no longer be over its own part is not told, and the smallest
 * part gives way first.
 */
const placeNames = (
  names: readonly Named[],
  room: number,
  keep: string | null,
): ReadonlyMap<string, number> => {
  let kept = names
  for (;;) {
    const left: number[] = []
    for (const [index, { at }] of kept.entries())
      left.push(index === 0 ? at : Math.max(at, left[index - 1]! + kept[index - 1]!.wide + APART))
    for (let index = kept.length - 1; index >= 0; index -= 1) {
      const most = index === kept.length - 1 ? room : left[index + 1]! - APART
      left[index] = Math.min(left[index]!, most - kept[index]!.wide)
    }
    const fits = kept.every(
      ({ at, end, wide }, index) =>
        left[index]! > -1 && left[index]! <= Math.max(at, end) && left[index]! + wide >= at,
    )
    if (fits || kept.length < 2)
      return new Map(kept.map(({ id }, index) => [id, Math.max(0, left[index]!)]))
    const least = kept
      .filter(({ id }) => id !== keep)
      .reduce((one, other) => (other.part < one.part ? other : one))
    kept = kept.filter((one) => one !== least)
  }
}

function Band({
  name,
  parts,
  seen,
  onSee,
  compact,
}: {
  name: string
  parts: readonly Part[]
  seen: string | null
  onSee: (id: string) => void
  compact: boolean
}) {
  const line = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(compact ? 358 : 1000)
  useLayoutEffect(() => {
    const element = line.current
    if (element === null) return
    const watch = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setRoom(entry.contentRect.width)
    })
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  const cells = compact ? CELLS_PHONE : CELLS
  const given = shareOut(
    parts.map(({ part }) => part),
    cells,
  )
  const shades = parts.length <= 4 ? FEW : MANY
  let from = 0
  const spread = parts.map((part, index) => {
    const start = from
    from += given[index]!
    const text = `${part.name} ${percent(part.part, Math.abs(part.part) < 0.1 ? 1 : 0)}`
    return { ...part, start, many: given[index]!, text }
  })
  const names = placeNames(
    spread
      .filter(({ many }) => many > 0)
      .map(({ id, start, many, text, part }) => ({
        id,
        at: (start / cells) * room,
        end: ((start + many) / cells) * room,
        wide: widthOf(text),
        part,
      })),
    room,
    seen,
  )
  return (
    <div {...stylex.props(styles.band, compact && styles.bandPhone)}>
      <span {...stylex.props(styles.name, compact && styles.namePhone)}>{name}</span>
      <div
        ref={line}
        role="img"
        aria-label={spread.map(({ text }) => text).join(', ')}
        {...stylex.props(styles.line, compact && styles.linePhone)}
      >
        {spread.map(({ id, text }) => {
          const left = names.get(id)
          return left === undefined ? null : (
            <span
              key={id}
              {...stylex.props(
                styles.label,
                id === seen && styles.labelOn,
                styles.at(`${left.toFixed(1)}px`),
              )}
            >
              {text}
            </span>
          )
        })}
        <div {...stylex.props(styles.cells, compact && styles.cellsPhone)}>
          {spread.flatMap(({ id, many }, index) =>
            Array.from({ length: many }, (_, cell) => (
              <span
                key={`${id} ${String(cell)}`}
                onPointerEnter={() => onSee(id)}
                {...stylex.props(
                  styles.cell,
                  cell === 0 && styles.first,
                  seen === null ? shades[index % 4]! : id === seen ? styles.on : styles.off,
                )}
              />
            )),
          )}
        </div>
      </div>
    </div>
  )
}
