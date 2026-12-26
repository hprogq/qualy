// How the points of a number of people lie, and where the line of a quota
// falls among them. Read by the page as by the server, so that a line dragged
// along the scores says at once what the server says of it.
//
// Amounts are whole hundredths here: exact, and added up without rounding.
// They are written out as amounts only where somebody reads them.

/** every total somebody has, once, the lowest first, with how many have it */
export interface Spread {
  readonly totals: readonly number[]
  readonly people: readonly number[]
}

/** an amount as an account writes it, in hundredths */
export const hundredths = (amount: string): number => Math.round(Number(amount) * 100)

/** hundredths as an amount; what is worked out from several may lie between two of them */
export const amountOf = (value: number): string => {
  const rounded = Math.round(Math.abs(value))
  const said = `${Math.floor(rounded / 100)}.${String(rounded % 100).padStart(2, '0')}`
  return value < 0 && rounded > 0 ? `-${said}` : said
}

export const spreadOf = (values: Iterable<number>): Spread => {
  const sorted = Float64Array.from(values).sort()
  const totals: number[] = []
  const people: number[] = []
  for (const value of sorted) {
    if (totals.at(-1) === value) people[people.length - 1]! += 1
    else {
      totals.push(value)
      people.push(1)
    }
  }
  return { totals, people }
}

export const peopleIn = ({ people }: Spread): number => people.reduce((sum, many) => sum + many, 0)

/** the one so many places from the lowest, counted from none */
const standingAt = ({ totals, people }: Spread, place: number): number => {
  let before = 0
  for (const [at, many] of people.entries()) {
    before += many
    if (place < before) return totals[at]!
  }
  return totals.at(-1) ?? 0
}

/** between the two who stand closest to it, in proportion */
export const quantileOf = (spread: Spread, part: number): number => {
  const place = (peopleIn(spread) - 1) * part
  const below = Math.floor(place)
  const lower = standingAt(spread, below)
  return lower + (standingAt(spread, Math.ceil(place)) - lower) * (place - below)
}

export interface Figures {
  readonly mean: number
  readonly median: number
  readonly lower: number
  readonly upper: number
  /** of a sample; null where there is only one */
  readonly deviation: number | null
  readonly lowest: number
  readonly highest: number
}

/** null where there is nobody */
export const figuresOf = (spread: Spread): Figures | null => {
  const { totals, people } = spread
  const many = peopleIn(spread)
  if (many === 0) return null
  const mean = totals.reduce((sum, total, at) => sum + total * people[at]!, 0) / many
  const apart = totals.reduce((sum, total, at) => sum + (total - mean) ** 2 * people[at]!, 0)
  return {
    mean,
    median: quantileOf(spread, 0.5),
    lower: quantileOf(spread, 0.25),
    upper: quantileOf(spread, 0.75),
    deviation: many < 2 ? null : Math.sqrt(apart / (many - 1)),
    lowest: totals[0]!,
    highest: totals.at(-1)!,
  }
}

/** how many get a place: a share of the people, in per cent, or so many of them */
export type Quota =
  | { readonly by: 'share'; readonly share: number }
  | { readonly by: 'places'; readonly places: number }

/** at least one place, and no more than there are people; none where there is nobody */
export const placesOf = (quota: Quota, people: number): number =>
  people === 0
    ? 0
    : Math.min(
        people,
        Math.max(1, Math.round(quota.by === 'share' ? (people * quota.share) / 100 : quota.places)),
      )

/** the total that takes the last place, and the next one that does not get any */
export interface Line {
  readonly cut: number
  /** null where nobody comes after */
  readonly next: number | null
}

export const lineOf = ({ totals, people }: Spread, places: number): Line | null => {
  if (places < 1) return null
  let taken = 0
  for (let at = totals.length - 1; at >= 0; at -= 1) {
    taken += people[at]!
    if (taken < places) continue
    // as many with this total as there are places left, and more of them after
    const next = taken > places ? totals[at]! : (totals[at - 1] ?? null)
    return { cut: totals[at]!, next }
  }
  return null
}

/** how many have this total or a higher one */
export const reaching = ({ totals, people }: Spread, total: number): number =>
  people.reduce((sum, many, at) => (totals[at]! >= total ? sum + many : sum), 0)

/** how many stand no further from the line than this, on either side of it */
export const nearLine = ({ totals, people }: Spread, cut: number, within: number): number =>
  people.reduce((sum, many, at) => (Math.abs(totals[at]! - cut) <= within ? sum + many : sum), 0)

/** the widths a column of a chart of points may have */
const WIDTHS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000]

/** an axis along the points, cut into columns of one width */
export interface Axis {
  readonly from: number
  readonly to: number
  readonly width: number
  readonly columns: number
}

/**
 * The axis these totals are shown along: as many columns as that number of
 * people fills, and never more than there is room for.
 */
export const axisOf = (spread: Spread, room: number): Axis => {
  const lowest = spread.totals[0] ?? 0
  const highest = spread.totals.at(-1) ?? 0
  const wanted = Math.min(room, Math.max(10, Math.round(Math.sqrt(peopleIn(spread)) * 3)))
  const span = Math.max(1, highest - lowest)
  const fitting = WIDTHS.find((width) => span / width <= wanted)
  // past the widest of them, whole ten times of it
  const width = fitting ?? 2000 * Math.ceil(span / 2000 / wanted)
  const from = Math.floor(lowest / width) * width
  const to = (Math.floor(highest / width) + 1) * width
  return { from, to, width, columns: Math.round((to - from) / width) }
}

/** how many of a column got a place, stand close to the line, or got none */
export interface Column {
  readonly inside: number
  readonly near: number
  readonly outside: number
}

/** `line` is null while nobody is looked for a line */
export const columnsOf = (
  { totals, people }: Spread,
  { from, width, columns }: Axis,
  line: { readonly cut: number; readonly within: number } | null,
): readonly Column[] => {
  const found = Array.from({ length: columns }, () => ({ inside: 0, near: 0, outside: 0 }))
  for (const [at, total] of totals.entries()) {
    const column = found[Math.min(columns - 1, Math.max(0, Math.floor((total - from) / width)))]!
    const many = people[at]!
    if (line === null) column.outside += many
    else if (Math.abs(total - line.cut) <= line.within) column.near += many
    else if (total > line.cut) column.inside += many
    else column.outside += many
  }
  return found
}
