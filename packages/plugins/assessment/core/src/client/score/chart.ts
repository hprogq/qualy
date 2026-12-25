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
/** about as wide as a day is written */
const ROOM_FOR_DAY = 62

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
  readonly days: readonly { readonly at: number; readonly x: number; readonly ends: boolean }[]
}

const round = (value: number) => Math.round(value * 10) / 10

export const chartOf = (
  points: readonly Point[],
  dayOf: (at: number) => string,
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
  const days: { at: number; x: number; ends: boolean }[] = []
  let day = ''
  let taken = -ROOM_FOR_DAY
  for (const { at, x } of spots) {
    const key = dayOf(at)
    if (key === day) continue
    day = key
    // written from the change on, or up to the edge where that would run over it
    const ends = x + ROOM_FOR_DAY > WIDE
    const from = ends ? WIDE - ROOM_FOR_DAY : x
    if (from < taken + ROOM_FOR_DAY) continue
    taken = from
    days.push({ at, x: ends ? WIDE : x, ends })
  }
  return {
    line,
    ground: `${line}V${GROUND}H${first!.x}Z`,
    spots,
    marked: step >= ROOM_FOR_MARKS,
    days,
  }
}

/** the change a place along the line belongs to: the last one before it */
export const spotAt = (chart: TotalChart, x: number): Spot =>
  chart.spots.findLast((spot) => spot.x <= x) ?? chart.spots[0]!
