import { readingsOf, worded } from '../structure/markers.ts'

/** whether a number is one by how it is written, whatever stands beside it: （三）, 2., ① */
const speaks = (shape: string): boolean => {
  const [before = '', kind = '', after = ''] = shape.split('|')
  return !worded(shape) && (before !== '' || after !== '' || kind.startsWith('sign'))
}

/**
 * The number a text begins with, and the rest of it: what is cut off a
 * clause may have one of its own. Words before a figure are of the number
 * only where others in the same text are counted so: 第3条 is one, and in
 * 校级加 1 分 there is none.
 */
export const labelled = (
  text: string,
  /** the numbers there are beside it */
  others: readonly string[] = [],
): { readonly label: string; readonly body: string } => {
  const first = text.trimStart()
  const shapes = new Set(
    others.flatMap((label) =>
      readingsOf(`${label} x`).flatMap(({ shape, length }) =>
        length >= label.length ? [shape] : [],
      ),
    ),
  )
  const marker = readingsOf(first)
    .filter(({ shape }) => shapes.has(shape) || speaks(shape))
    .toSorted((a, b) => b.length - a.length)[0]
  return marker === undefined
    ? { label: '', body: first.trimEnd() }
    : { label: first.slice(0, marker.length).trim(), body: first.slice(marker.length).trim() }
}
