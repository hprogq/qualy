import type { Clause, PageOfPaper } from '../api.ts'

// Where on the pages of a file something stands, worked out from its lines.

/** left, top, right and bottom, in thousandths of the page */
export type Box = readonly [number, number, number, number]

/** which page a line is of, by its name: `5-12` */
export const pageOfLine = (line: string): number => Number(line.split('-')[0])

/** the pages a clause stands on, the first of them first */
export const pagesOfClause = ({ lines }: Pick<Clause, 'lines'>): readonly number[] => [
  ...new Set(lines.map(pageOfLine)),
]

const around = (boxes: readonly Box[], by: number): Box => [
  Math.max(0, Math.min(...boxes.map(([l]) => l)) - by),
  Math.max(0, Math.min(...boxes.map(([, t]) => t)) - by),
  Math.min(1000, Math.max(...boxes.map(([, , r]) => r)) + by),
  Math.min(1000, Math.max(...boxes.map(([, , , b]) => b)) + by),
]

/** the one box around some lines of a page; null where none of them has a place on it */
export const boxOf = (page: PageOfPaper | undefined, lines: readonly string[]): Box | null => {
  if (page === undefined) return null
  const own = new Set(lines)
  const places = page.lines.flatMap(({ id, place }) =>
    own.has(id) && place !== null ? [place] : [],
  )
  return places.length === 0 ? null : around(places, 8)
}

const WIDE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\u3000-\u303f\uff00-\uffef]/u
const widthOf = (text: string) =>
  [...text].reduce((sum, letter) => sum + (WIDE.test(letter) ? 2 : 1), 0)

/**
 * About where some words of a line stand in it, by how wide letters are set:
 * near enough to be seen at once, and never said to be exact.
 */
export const boxOfWords = (
  page: PageOfPaper | undefined,
  {
    line,
    before,
    reading,
  }: { readonly line: string; readonly before: string; readonly reading: string },
): Box | null => {
  const found = page?.lines.find(({ id }) => id === line)
  if (found === undefined || found.place === null) return null
  const [l, t, r, b] = found.place
  const at = found.text.indexOf(before + reading)
  const from = at === -1 ? 0 : at + before.length
  const all = Math.max(1, widthOf(found.text))
  const step = (r - l) / all
  const start = l + widthOf(found.text.slice(0, from)) * step
  const long = at === -1 ? all : Math.max(1, widthOf(reading))
  return around([[Math.round(start), t, Math.round(start + long * step), b]], 5)
}

/** an upright sheet of paper, until the page has said what it is */
const PAPER = 1 / Math.SQRT2

/** how wide a page is for how high */
export const ratioOf = ({
  width,
  height,
}: {
  readonly width: number | null
  readonly height: number | null
}): number => (width !== null && height !== null && height > 0 ? width / height : PAPER)
