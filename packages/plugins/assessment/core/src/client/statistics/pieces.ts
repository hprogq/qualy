// Amounts drawn as pieces of one size. A piece stands for so many people or
// claims, or for so much of a share, and what is left over is a part of one,
// so that nothing is rounded up into more than there is.

/** what one piece may stand for */
const COUNTS = [1, 2, 5].flatMap((step) =>
  [1, 10, 100, 1000, 10_000, 100_000].map((by) => step * by),
)
const SIZES = COUNTS.toSorted((a, b) => a - b)
const SHARES = [0.0025, 0.005, 0.01, 0.02, 0.025, 0.05, 0.1]

/** the smallest that keeps the most there is within so many pieces */
export const pieceFor = (most: number, room: number): number =>
  SIZES.find((one) => most / one <= room) ?? SIZES.at(-1)!
export const shareFor = (most: number, room: number): number =>
  SHARES.find((one) => most / one <= room) ?? SHARES.at(-1)!

/** whole pieces, and what is left of the last one; a hundredth of one is none */
export const piecesOf = (amount: number, each: number): readonly number[] => {
  const many = Math.max(0, amount) / each
  const whole = Math.floor(many + 0.02)
  const rest = many - whole
  return [...Array.from({ length: whole }, () => 1), ...(rest > 0.02 ? [rest] : [])]
}

/**
 * So many cells shared out in proportion, one at least to whatever is more
 * than nothing: the ones left over go to whoever is short of the most.
 */
export const shareOut = (parts: readonly number[], cells: number): readonly number[] => {
  const kept = parts.map((part) => Math.max(0, part))
  const all = kept.reduce((sum, part) => sum + part, 0)
  if (all === 0) return parts.map(() => 0)
  const wanted = kept.map((part) => (part / all) * cells)
  const given = wanted.map((want) => (want === 0 ? 0 : Math.max(1, Math.floor(want))))
  const short = () => given.map((many, at) => wanted[at]! - many)
  let left = cells - given.reduce((sum, many) => sum + many, 0)
  while (left !== 0) {
    const gaps = short()
    const at = gaps.reduce(
      (best, gap, index) =>
        given[index] === 0 || (left < 0 && given[index]! <= 1)
          ? best
          : best === -1 || (left > 0 ? gap > gaps[best]! : gap < gaps[best]!)
            ? index
            : best,
      -1,
    )
    if (at === -1) break
    given[at]! += Math.sign(left)
    left -= Math.sign(left)
  }
  return given
}

/** the marks along an axis: whole steps of it, and no more than there is room for */
export const marksAlong = (
  from: number,
  to: number,
  room: number,
  steps: readonly number[],
): readonly number[] => {
  const step = steps.find((one) => (to - from) / one <= room) ?? steps.at(-1)!
  const first = Math.ceil(from / step)
  return Array.from(
    { length: Math.max(0, Math.floor(to / step) - first + 1) },
    (_, at) => (first + at) * step,
  )
}
/** hundredths a scale of points is marked by */
export const POINT_STEPS = [
  100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 500_000,
]
