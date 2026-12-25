// Where the edges of some stretches of time fall along a strip of so many
// pieces, whatever strip it is: an afternoon beside half a year still has a few
// of them, and a moment is placed within its own stretch.

/** where each edge falls, in pieces, when no stretch may have fewer than a few of them */
export const seatsOf = (edges: readonly number[], count: number): readonly number[] => {
  const lengths = edges.slice(1).map((edge, index) => edge - edges[index]!)
  const least = Math.min(count / 12.5, (count / lengths.length) * 0.7)
  const fixed = new Set<number>()
  for (;;) {
    const total = lengths.reduce((sum, one, index) => sum + (fixed.has(index) ? 0 : one), 0)
    const room = count - fixed.size * least
    const short = lengths.flatMap((one, index) =>
      !fixed.has(index) && (total === 0 || (one / total) * room < least) ? [index] : [],
    )
    if (short.length === 0) break
    for (const index of short) fixed.add(index)
    // all of them short: they share the room as it is
    if (fixed.size === lengths.length) break
  }
  const all = fixed.size === lengths.length
  const total = lengths.reduce((sum, one, index) => sum + (fixed.has(index) ? 0 : one), 0)
  const room = count - fixed.size * least
  const seats = [0]
  lengths.forEach((one, index) => {
    const wide = all ? count / lengths.length : fixed.has(index) ? least : (one / total) * room
    seats.push(seats[index]! + wide)
  })
  return seats
}

/** what lies at `x` along `from`, as its place along `to`, stretch by stretch */
export const along = (from: readonly number[], to: readonly number[], x: number): number => {
  const last = from.length - 2
  let at = 0
  while (at < last && x >= from[at + 1]!) at += 1
  const [a, b] = [from[at]!, from[at + 1]!]
  const share = b === a ? 0 : (x - a) / (b - a)
  return to[at]! + share * (to[at + 1]! - to[at]!)
}
