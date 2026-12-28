import type { Part } from './tables.ts'

// What stands side by side on a page and is read one after the other: the
// columns of a page, and the boxes of a slide.
//
// Words beside one another are a row of a table as often as they are lines of
// two columns, and nothing on the page says which. What tells them apart is
// how lines fill their room: a paragraph runs to its edge on every line but
// the last, and the cells of a table end where their words do.

/** as near as two lines of one paragraph begin, or have their middles, in thousandths */
const NEAR = 6
/** as narrow as the room between two columns may be */
const GUTTER = 12
/** a line that ends within this part of the width of its paragraph is full */
const RAGGED = 0.16
/** as many letters as a full line has at least: a cell is often shorter */
const LINE_LEAST = 8

interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

const boxOf = (parts: readonly Part[]): Box => ({
  left: Math.min(...parts.map(({ place }) => place[0])),
  top: Math.min(...parts.map(({ place }) => place[1])),
  right: Math.max(...parts.map(({ place }) => place[2])),
  bottom: Math.max(...parts.map(({ place }) => place[3])),
})

/** lines right under one another that begin alike, or have the same middle */
const stacksOf = (parts: readonly Part[]): readonly (readonly Part[])[] => {
  const stacks: Part[][] = []
  for (const part of parts.toSorted((a, b) => a.place[1] - b.place[1])) {
    const [left, top, right, bottom] = part.place
    const high = bottom - top
    const above = stacks.findLast((stack) => {
      const [l, , r, b] = stack.at(-1)!.place
      const gap = top - b
      const alike = Math.abs(l - left) < NEAR || Math.abs(l + r - left - right) < 2 * NEAR
      return alike && gap > -high / 2 && gap < high * 1.2
    })
    if (above) above.push(part)
    else stacks.push([part])
  }
  return stacks
}

const isParagraph = (stack: readonly Part[]): boolean => {
  if (stack.length < 2) return false
  const { left, right } = boxOf(stack)
  const full = stack.slice(0, -1)
  return full.every(
    ({ place, text }) =>
      place[2] - place[0] >= (right - left) * (1 - RAGGED) &&
      [...text.replace(/\s/gu, '')].length >= LINE_LEAST,
  )
}

const beside = (one: Box, other: Box): boolean =>
  one.right + GUTTER <= other.left && one.top < other.bottom && other.top < one.bottom

/** where nothing of a page stands, along one of its sides: from and to, the first of them first */
const gapsAlong = (
  parts: readonly Part[],
  from: 0 | 1,
  to: 2 | 3,
): readonly (readonly [number, number])[] => {
  const spans = parts
    .map(({ place }) => [place[from], place[to]] as const)
    .toSorted(([a], [b]) => a - b)
  const gaps: (readonly [number, number])[] = []
  let reached = -Infinity
  for (const [start, end] of spans) {
    if (reached !== -Infinity && start > reached) gaps.push([reached, start])
    reached = Math.max(reached, end)
  }
  return gaps
}

/**
 * The words of a page in the stretches in which they are read, each to be
 * read across by itself. A page without columns is one of them.
 *
 * Cut down wherever paragraphs stand on both sides and nothing in the way;
 * where something spans both, a title or a picture's caption, cut across
 * first and look again.
 */
export const stretchesOf = (parts: readonly Part[]): readonly (readonly Part[])[] => {
  const paragraphs = stacksOf(parts)
    .filter(isParagraph)
    .map((stack) => boxOf(stack))
  if (!paragraphs.some((one) => paragraphs.some((other) => beside(one, other)))) return [parts]
  for (const [end, start] of gapsAlong(parts, 0, 2)) {
    if (start - end < GUTTER) continue
    const parted = paragraphs.some(
      (one) =>
        one.right <= end && paragraphs.some((other) => other.left >= start && beside(one, other)),
    )
    if (!parted) continue
    return [
      ...stretchesOf(parts.filter(({ place }) => place[2] <= end)),
      ...stretchesOf(parts.filter(({ place }) => place[0] >= start)),
    ]
  }
  const [cut] = gapsAlong(parts, 1, 3).toSorted(([a, b], [c, d]) => d - c - (b - a))
  if (cut === undefined) return [parts]
  return [
    ...stretchesOf(parts.filter(({ place }) => place[3] <= cut[0])),
    ...stretchesOf(parts.filter(({ place }) => place[1] >= cut[1])),
  ]
}
