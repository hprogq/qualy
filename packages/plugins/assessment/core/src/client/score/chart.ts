// The line of a total as it changed, one change after another.
//
// Every change takes the same room, however long nothing happened before it:
// a round may be open for filing half a year and be decided in a week, and
// on a scale of time that week would be one stroke at the edge. The days are
// written under it, so what is close together and what is not is still read.
//
// Pure, in units of its own; the drawing scales it to the room there is.

export const WIDE = 344
const TOP = 24
const BOTTOM = 100
/** where the ground under the line ends, and the baseline of the days under that */
export const GROUND = 112
export const DAYS_AT = 134
export const TALL = 138

/** closer than this and the marks of two changes run into each other */
const ROOM_FOR_MARKS = 9
/** what stands between two days at the least */
const BETWEEN_DAYS = 12

export interface Point {
  readonly position: string
  readonly at: number
  readonly total: number
}

export interface Spot extends Point {
  readonly x: number
  readonly y: number
}

export interface TotalChart {
  readonly line: string
  readonly ground: string
  readonly spots: readonly Spot[]
  readonly marked: boolean
  /** the days there is room to name, at the first change of each */
  readonly days: readonly {
    readonly at: number
    readonly x: number
    readonly ends: boolean
    readonly name: string
  }[]
}

/** about how wide words are in the size the chart is written in: a digit takes half of what a character does */
export const widthOf = (words: string): number =>
  [...words].reduce((sum, one) => sum + (one.codePointAt(0)! < 0x2e80 ? 7 : 12), 0)

/**
 * How high a figure stands over the line without touching it, over all of the
 * line it is written above.
 */
export const clearOf = (spots: readonly Spot[], from: number, to: number): number =>
  Math.min(
    ...spots.filter(({ x }, at) => x < to && (spots[at + 1]?.x ?? WIDE) > from).map(({ y }) => y),
  )

const round = (value: number) => Math.round(value * 10) / 10

export const chartOf = (
  points: readonly Point[],
  dayOf: (at: number) => string,
  /** how a day is written, which says how much room it takes */
  nameOf: (at: number) => string,
): TotalChart | null => {
  // the beginning is only drawn where there is little else: beside it, the
  // first large amount would press every change after it flat
  const shown = points.length > 2 ? points.slice(1) : points
  if (shown.length < 2) return null
  const totals = shown.map(({ total }) => total)
  const low = Math.min(...totals)
  const range = Math.max(...totals) - low || 1
  const step = WIDE / shown.length
  const spots = shown.map((point, index): Spot => ({
    ...point,
    x: round(index * step),
    y: round(BOTTOM - ((point.total - low) / range) * (BOTTOM - TOP)),
  }))
  const [first] = spots
  const line = `${spots
    .slice(1)
    .reduce((path, { x, y }) => `${path}H${x}V${y}`, `M${first!.x} ${first!.y}`)}H${WIDE}`
  // the first change of every day, written from there on, or up to the edge
  // where that would run over it
  const begun = spots
    .filter(({ at }, index) => index === 0 || dayOf(at) !== dayOf(spots[index - 1]!.at))
    .map(({ at, x }) => {
      const name = nameOf(at)
      const wide = widthOf(name)
      const ends = x + wide > WIDE
      return { at, name, ends, x: ends ? WIDE : x, from: ends ? WIDE - wide : x, wide }
    })
  // the first and the last are told before any between them
  const [opens] = begun
  const closes = begun.at(-1)!
  const days = begun.length < 2 ? [...begun] : [opens!]
  const clear = (one: (typeof begun)[number], next: (typeof begun)[number]) =>
    one.from + one.wide + BETWEEN_DAYS <= next.from
  if (begun.length > 1) {
    for (const one of begun.slice(1, -1))
      if (clear(days.at(-1)!, one) && clear(one, closes)) days.push(one)
    if (clear(days.at(-1)!, closes)) days.push(closes)
  }
  return {
    line,
    ground: `${line}V${GROUND}H${first!.x}Z`,
    spots,
    marked: step >= ROOM_FOR_MARKS,
    days: days.map(({ at, x, ends, name }) => ({ at, x, ends, name })),
  }
}

/** the change a place along the line belongs to: the last one before it */
export const spotAt = (chart: TotalChart, x: number): Spot =>
  chart.spots.findLast((spot) => spot.x <= x) ?? chart.spots[0]!
