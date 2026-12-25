import { isScaled } from '../../claims-table/columns.ts'
import type { Column, Facts } from './column.ts'
import type { Chosen, Stretch } from './place.ts'

// The strip over a column: what has names in shares, the most frequent first;
// what has a scale as how it lies from the least to the most. Small upright
// pieces either way, so a glance along the heads says where a table is even
// and where it is not.

/** how a piece is inked: by how frequent it is, or by whether it is among what was chosen */
export type BitTone =
  | 'first'
  | 'second'
  | 'third'
  | 'fourth'
  | 'fifth'
  | 'even'
  | 'rest'
  | 'none'
  | 'chosen'
  | 'left'

export interface Bit {
  readonly tone: BitTone
  /** the middle of a scale stands tallest, the half around it taller than the ends */
  readonly tall: 0 | 1 | 2
  readonly of:
    | { readonly kind: 'value'; readonly key: string; readonly many: number }
    /** everything past the values that got a piece of their own */
    | { readonly kind: 'rest'; readonly kinds: number; readonly many: number }
    | {
        readonly kind: 'stretch'
        readonly from: number
        readonly to: number
        readonly many: number
      }
    | null
}

const NOTHING: Bit = { tone: 'none', tall: 0, of: null }
const blank = (count: number): readonly Bit[] => Array.from({ length: count }, () => NOTHING)

const FREQUENCY = ['first', 'second', 'third', 'fourth', 'fifth'] as const

/**
 * Pieces for each of these amounts, `count` in all: something is never drawn
 * as nothing, and what is over goes to whoever is owed the most.
 */
export const allotted = (amounts: readonly number[], count: number): readonly number[] => {
  const total = amounts.reduce((sum, one) => sum + one, 0)
  if (total === 0) return amounts.map(() => 0)
  const due = amounts.map((one) => (one / total) * count)
  const given = due.map((one, at) => (amounts[at] === 0 ? 0 : Math.max(1, Math.floor(one))))
  let over = count - given.reduce((sum, one) => sum + one, 0)
  const owed = given
    .map((_, at) => at)
    .filter((at) => amounts[at]! > 0)
    .toSorted((a, b) => due[b]! - given[b]! - (due[a]! - given[a]!))
  for (let turn = 0; over > 0; turn += 1, over -= 1) given[owed[turn % owed.length]!]! += 1
  while (over < 0) {
    const most = given.indexOf(Math.max(...given))
    given[most]! -= 1
    over += 1
  }
  return given
}

const sharesOf = (facts: Facts, count: number, chosen: readonly string[] | null) => {
  if (facts.filled === 0) return blank(count)
  // every value its own piece while they are few; past that the frequent
  // ones, and one stretch for all the others
  const room = Math.max(3, Math.floor(count * 0.55))
  const head = facts.values.slice(0, facts.kinds <= room ? facts.kinds : room)
  const rest = facts.filled - head.reduce((sum, one) => sum + one.many, 0)
  const pieces = allotted([...head.map(({ many }) => many), rest], count)
  // where everybody said something else no value is more frequent than another
  const even = (head[0]?.many ?? 0) <= 1
  return pieces.flatMap((many, at): readonly Bit[] => {
    const value = head[at]
    const on = value !== undefined && chosen?.includes(value.key) === true
    return Array.from({ length: many }, () => ({
      tone:
        chosen !== null
          ? on
            ? 'chosen'
            : 'left'
          : value === undefined
            ? 'rest'
            : even
              ? 'even'
              : FREQUENCY[Math.min(at, FREQUENCY.length - 1)]!,
      tall: on ? 1 : 0,
      of:
        value === undefined
          ? { kind: 'rest', kinds: facts.kinds - head.length, many: rest }
          : { kind: 'value', ...value },
    }))
  })
}

/** where a stretch of a counted scale begins and ends, on whole numbers */
const wholeEnds = (from: number, to: number, last: boolean) => ({
  from: Math.ceil(from - 1e-6),
  to: last ? to : Math.ceil(to - 1e-6) - 1,
})

const densityOf = (
  scale: NonNullable<Facts['scale']>,
  count: number,
  counted: boolean,
  chosen: Stretch | null,
) => {
  const { least, most, bins } = scale
  const width = (most - least) / count || 1
  const each = bins.length / count
  const many = Array.from({ length: count }, (_, at) =>
    bins.slice(at * each, (at + 1) * each).reduce((sum, one) => sum + one, 0),
  )
  const top = Math.max(...many, 1)
  const placeOf = (value: number) => Math.min(count - 1, Math.floor((value - least) / width + 1e-9))
  const [early, middle, late] = [scale.quarter, scale.middle, scale.threeQuarters].map(placeOf)
  return many.map((here, at): Bit => {
    const last = at === count - 1
    const ends = { from: least + at * width, to: last ? most : least + (at + 1) * width }
    // the upper end belongs to the next stretch, and is left out of this one
    const { from, to } = counted
      ? wholeEnds(ends.from, ends.to, last)
      : { from: ends.from, to: last ? most : ends.to - width * 1e-6 }
    const on =
      chosen !== null &&
      here > 0 &&
      to >= (chosen.from ?? -Infinity) &&
      from <= (chosen.to ?? Infinity)
    const share = Math.sqrt(here / top)
    return {
      tone:
        chosen !== null
          ? on
            ? 'chosen'
            : 'left'
          : at === middle
            ? 'chosen'
            : here === 0
              ? 'none'
              : share > 0.7
                ? 'second'
                : share > 0.38
                  ? 'third'
                  : share > 0.2
                    ? 'fourth'
                    : 'fifth',
      tall: at === middle && chosen === null ? 2 : at >= early! && at <= late! ? 1 : 0,
      of: { kind: 'stretch', from, to, many: here },
    }
  })
}

/** the strip over a column, in this many pieces; a scale is told in halves, thirds and so on of its own */
export const stripOf = (
  column: Pick<Column, 'kind' | 'whole'>,
  facts: Facts,
  count: number,
  chosen: Chosen | null,
): readonly Bit[] => {
  if (!isScaled(column.kind))
    return sharesOf(facts, count, Array.isArray(chosen) ? (chosen as readonly string[]) : null)
  if (facts.scale === null) return blank(count)
  const counted = column.kind === 'date' || (column.kind === 'number' && column.whole === true)
  return densityOf(
    facts.scale,
    count,
    counted,
    chosen !== null && !Array.isArray(chosen) ? (chosen as Stretch) : null,
  )
}

/** as many pieces as a head this wide has room for: a part of what a scale was counted in */
const COUNTS = [24, 16, 12, 8, 6] as const
export const piecesFor = (width: number): number =>
  COUNTS.find((count) => count * 8.5 <= width - 26) ?? COUNTS.at(-1)!
