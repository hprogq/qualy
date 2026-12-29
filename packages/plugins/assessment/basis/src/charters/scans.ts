import type { Place } from '@qualy/plugin-documents/document'
import type { PageLine } from './shapes.ts'

// One page read by two models, each told nothing of the other.
//
// The first is the better reader and the second knows where a line stands.
// Neither is always right, and where they are wrong they are seldom wrong
// alike: so a place they read differently is one for somebody to look at,
// and everywhere else both of them saw the same.

export interface ReadLine {
  readonly text: string
  readonly place: Place | null
}

/** a place that was read in two ways, in the first reader's line */
export interface DoubtDraft {
  readonly line: string
  /** a few letters before it and after it in that line, to find it again by */
  readonly before: string
  readonly after: string
  /** what the first read, and what the second did; empty where one saw nothing there */
  readonly readings: readonly [string, string]
}

/** each where it stands among those of its page: with its line, whenever it was found */
export const seated = <D extends { readonly line: string }>(
  doubts: readonly D[],
): readonly (D & { readonly position: number })[] => {
  const many = new Map<string, number>()
  return doubts.map((doubt) => {
    const before = many.get(doubt.line) ?? 0
    many.set(doubt.line, before + 1)
    return {
      ...doubt,
      position: Number(doubt.line.split('-')[1] ?? 0) * 100 + Math.min(before, 99),
    }
  })
}

/** a row both of them read alike, and the second put into other cells */
export interface MovedDraft {
  readonly line: string
  readonly cells: readonly string[]
}

export interface TwiceRead {
  readonly lines: readonly PageLine[]
  readonly doubts: readonly DoubtDraft[]
  readonly moved: readonly MovedDraft[]
  /** whether so much of it was read differently that nobody can be sure of any of it */
  readonly unclear: boolean
}

interface HeldAgainst extends Omit<TwiceRead, 'unclear' | 'moved'> {
  /** how much of what both of them read they read differently, from 0 to 1 */
  readonly apart: number
  /** how many letters somebody has to look at */
  readonly asked: number
}

/** a line as it is kept, a row of a table by its cells */
interface Row {
  readonly text: string
  readonly cells?: readonly string[]
  readonly place: Place | null
}

const rowOf = ({ text, place }: ReadLine): Row => {
  const cells = text.split('|').map((cell) => cell.trim())
  return cells.length > 1
    ? { text: cells.filter((cell) => cell !== '').join(' '), cells, place }
    : { text, place }
}

interface Letter {
  readonly said: string
  readonly line: number
  /** which cell of its line it is in, where the line is a row of a table */
  readonly cell: number
  readonly at: number
  readonly length: number
}

/**
 * A wide letter and a narrow one of the same are the same, and so are a large
 * one and a small one; and the room between them is no letter.
 */
const lettersOf = (rows: readonly Row[]): readonly Letter[] =>
  rows.flatMap(({ text, cells }, line) => {
    const letters: Letter[] = []
    let at = 0
    for (const [cell, part] of (cells?.filter((one) => one !== '') ?? [text]).entries()) {
      // as they are joined in the text of the row
      if (cell > 0) at += 1
      for (const letter of part) {
        const said = letter.normalize('NFKC').toLowerCase()
        if (!/^\s*$/u.test(said)) letters.push({ said, line, cell, at, length: letter.length })
        at += letter.length
      }
    }
    return letters
  })

/** as many letters as a page may have before it is held against another whole */
const MOST_LETTERS = 6_000

interface Apart {
  readonly from: number
  readonly to: number
  readonly otherFrom: number
  readonly otherTo: number
}

/**
 * Which letter of one is which of the other, and the stretches where they
 * are not: what is left over once as many as possible were matched in their
 * order.
 */
const compared = (
  one: readonly Letter[],
  other: readonly Letter[],
): { readonly matches: Int32Array; readonly apart: readonly Apart[] } => {
  const [n, m] = [one.length, other.length]
  const matches = new Int32Array(n).fill(-1)
  // what both begin and end with needs no working out
  let head = 0
  while (head < n && head < m && one[head]!.said === other[head]!.said) {
    matches[head] = head
    head += 1
  }
  let tail = 0
  while (
    tail < n - head &&
    tail < m - head &&
    one[n - 1 - tail]!.said === other[m - 1 - tail]!.said
  ) {
    matches[n - 1 - tail] = m - 1 - tail
    tail += 1
  }
  const [rows, columns] = [n - head - tail, m - head - tail]
  const best = new Uint16Array((rows + 1) * (columns + 1))
  const seat = (i: number, j: number) => i * (columns + 1) + j
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      best[seat(i, j)] =
        one[head + i]!.said === other[head + j]!.said
          ? best[seat(i + 1, j + 1)]! + 1
          : Math.max(best[seat(i + 1, j)]!, best[seat(i, j + 1)]!)
    }
  }
  for (let i = 0, j = 0; i < rows && j < columns;) {
    if (one[head + i]!.said === other[head + j]!.said) {
      matches[head + i] = head + j
      i += 1
      j += 1
    } else if (best[seat(i + 1, j)]! >= best[seat(i, j + 1)]!) i += 1
    else j += 1
  }
  const apart: Apart[] = []
  let [at, there] = [0, 0]
  const close = (from: number, otherFrom: number) => {
    if (from > at || otherFrom > there) {
      apart.push({ from: at, to: from, otherFrom: there, otherTo: otherFrom })
    }
  }
  for (let i = 0; i < n; i++) {
    const match = matches[i]!
    if (match === -1) continue
    close(i, match)
    at = i + 1
    there = match + 1
  }
  close(n, m)
  return { matches, apart }
}

interface Cell {
  readonly said: string
  readonly place: Place | null
}

const cellOf = ({ line, cell }: Letter) => `${String(line)}/${String(cell)}`

const cellsIn = (letters: readonly Letter[], rows: readonly Row[]): ReadonlyMap<string, Cell> => {
  const cells = new Map<string, Cell>()
  for (const letter of letters) {
    const key = cellOf(letter)
    cells.set(key, {
      said: (cells.get(key)?.said ?? '') + letter.said,
      place: rows[letter.line]!.place,
    })
  }
  return cells
}

const shared = ([al, at, ar, ab]: Place, [bl, bt, br, bb]: Place): number =>
  Math.max(0, Math.min(ar, br) - Math.max(al, bl)) *
  Math.max(0, Math.min(ab, bb) - Math.max(at, bt))
const areaOf = ([l, t, r, b]: Place): number => (r - l) * (b - t)
/** as much of the smaller of two as means that they stand in one place */
const TOGETHER = 0.3

/** what a stretch says besides the whole cells the other reader has in the same place */
const besides = (
  stretch: readonly Letter[],
  own: ReadonlyMap<string, Cell>,
  others: ReadonlyMap<string, Cell>,
): string => {
  const pieces = new Map<string, string>()
  for (const letter of stretch) {
    const key = cellOf(letter)
    pieces.set(key, (pieces.get(key) ?? '') + letter.said)
  }
  return [...pieces]
    .filter(([key, said]) => {
      const { said: whole, place } = own.get(key)!
      if (said !== whole || place === null) return true
      return ![...others.values()].some(
        (other) =>
          other.said === said &&
          other.place !== null &&
          shared(place, other.place) > Math.min(areaOf(place), areaOf(other.place)) * TOGETHER,
      )
    })
    .map(([, said]) => said)
    .join('')
}

/** a letter that is part of a number or a word, and says little without the rest of it */
const JOINED = /^[\p{Nd}\p{Script=Latin}.%]$/u
/** marks that say nothing: all but those between two figures, which make another number of them */
const POINTS = /(?<!\p{N})[\p{P}\p{S}]+|(?<=\p{N})[\p{P}\p{S}]+(?!\p{N}|(?<=%))/gu
/** two places as near as this are one */
const NEAR = 2
/** a letter or two left out is misread as much as one taken for another */
const SLIP = 3
/** as many letters around a place as it takes to find it again */
const AROUND = 8

const boxOf = (places: readonly Place[]): Place => [
  Math.min(...places.map(([l]) => l)),
  Math.min(...places.map(([, t]) => t)),
  Math.max(...places.map(([, , r]) => r)),
  Math.max(...places.map(([, , , b]) => b)),
]

/** the words of a stretch as they are written, with the room they have */
const say = (letters: readonly Letter[], rows: readonly Row[]): string => {
  const lines = new Map<number, { from: number; to: number }>()
  for (const { line, at, length } of letters) {
    const from = lines.get(line)?.from ?? at
    lines.set(line, { from, to: at + length })
  }
  return [...lines].map(([line, { from, to }]) => rows[line]!.text.slice(from, to)).join(' ')
}

/** the stretches where they differ, those next to each other in a line as one */
const stretchesOf = (apart: readonly Apart[], one: readonly Letter[]): readonly Apart[] => {
  const joined: Apart[] = []
  for (const each of apart) {
    const last = joined.at(-1)
    const sameLine =
      last !== undefined && one[last.from]?.line === one[Math.min(each.from, one.length - 1)]?.line
    if (last !== undefined && sameLine && each.from - last.to <= NEAR) {
      joined[joined.length - 1] = { ...last, to: each.to, otherTo: each.otherTo }
    } else joined.push(each)
  }
  return joined
}

/** a stretch as far as the numbers and words it begins and ends in go: half a number is no reading of it */
const whole = (
  { from, to, otherFrom, otherTo }: Apart,
  one: readonly Letter[],
  other: readonly Letter[],
): Apart => {
  const { line } = one[Math.min(from, one.length - 1)]!
  const goesOn = (at: number, there: number, beside: readonly (Letter | undefined)[]) =>
    one[at]?.line === line &&
    JOINED.test(one[at].said) &&
    one[at].said === other[there]?.said &&
    beside.some((letter) => letter !== undefined && JOINED.test(letter.said))
  while (goesOn(from - 1, otherFrom - 1, [one[from], other[otherFrom]])) {
    from -= 1
    otherFrom -= 1
  }
  while (goesOn(to, otherTo, [one[to - 1], other[otherTo - 1]])) {
    to += 1
    otherTo += 1
  }
  return { from, to, otherFrom, otherTo }
}

const heldAgainst = (page: number, first: readonly Row[], second: readonly Row[]): HeldAgainst => {
  const [one, other] = [lettersOf(first), lettersOf(second)]
  const idOf = (line: number) => `${String(page)}-${String(line + 1)}`
  const kept = (row: Row, at: number, place = row.place): PageLine => ({
    id: idOf(at),
    ...row,
    place,
  })
  if (one.length === 0 || other.length === 0 || Math.max(one.length, other.length) > MOST_LETTERS) {
    return { lines: first.map((row, at) => kept(row, at)), doubts: [], apart: 0, asked: 0 }
  }
  const { matches, apart } = compared(one, other)

  // where a line stands is said by the lines of the other its letters are in
  const seats = first.map(() => new Map<number, number>())
  for (const [i, { line }] of one.entries()) {
    const match = matches[i]!
    if (match === -1) continue
    const there = other[match]!.line
    seats[line]!.set(there, (seats[line]!.get(there) ?? 0) + 1)
  }
  const lines = first.map((row, at) => {
    const own = one.filter((letter) => letter.line === at).length
    const places = [...seats[at]!].flatMap(([there, many]) => {
      const { place } = second[there]!
      return place !== null && many >= Math.max(1, own * 0.2) ? [place] : []
    })
    return kept(row, at, places.length > 0 ? boxOf(places) : row.place)
  })

  const [ownCells, otherCells] = [cellsIn(one, first), cellsIn(other, second)]
  const doubts: DoubtDraft[] = []
  let [odd, asked] = [0, 0]
  const saying = (letters: readonly Letter[]) =>
    letters
      .map(({ said }) => said)
      .join('')
      .replace(POINTS, '')
  for (const each of stretchesOf(apart, one)) {
    const own = one.slice(each.from, each.to)
    const theirs = other.slice(each.otherFrom, each.otherTo)
    const { from, to, otherFrom, otherTo } = whole(each, one, other)
    // marks set in another way are nothing to ask about, unless they stand in a number
    if (saying(one.slice(from, to)) === saying(other.slice(otherFrom, otherTo))) continue
    // a cell both of them saw in the same place was only read at another turn
    if (besides(own, ownCells, otherCells) === besides(theirs, otherCells, ownCells)) continue
    // a stretch only one of them saw says something of the other, not of the page
    const longest = Math.max(own.length, theirs.length)
    if ((own.length > 0 && theirs.length > 0) || longest <= SLIP) odd += longest
    asked += longest

    // what only the second saw stands after the letter before it
    const seat = one[Math.min(from, one.length - 1)]!
    const { line } =
      from < one.length && (to > from || from === 0 || seat.at > 0) ? seat : one[from - 1]!
    const { text } = first[line]!
    const inLine = one.slice(from, to).filter((letter) => letter.line === line)
    const before = one[from - 1]
    const start = inLine[0]?.at ?? (before?.line === line ? before.at + before.length : 0)
    const reading = say(inLine, first)
    doubts.push({
      line: idOf(line),
      before: text.slice(Math.max(0, start - AROUND), start),
      after: text.slice(start + reading.length, start + reading.length + AROUND),
      readings: [reading, say(other.slice(otherFrom, otherTo), second)],
    })
  }
  return { lines, doubts, apart: odd / one.length, asked }
}

/**
 * The lines of the second in the order the first has them, by where both of
 * them stand: one reads a table across and the other down it, and neither is
 * wrong. A line that stands on none of the first's stays behind the one before.
 */
const inTheOrderOf = (first: readonly Row[], second: readonly Row[]): readonly Row[] => {
  let last = -1
  return second
    .map((line, at) => {
      const over = first.map(({ place }) =>
        place === null || line.place === null ? 0 : shared(place, line.place),
      )
      const most = Math.max(0, ...over)
      if (most > 0) last = over.findIndex((area) => area >= most / 2)
      return { line, at, seat: last }
    })
    .toSorted((a, b) => a.seat - b.seat || a.at - b.at)
    .map(({ line }) => line)
}

/** so much of a page read in two ways is a page nobody can be sure of */
const UNCLEAR = 0.015
const UNCLEAR_LEAST = 4
/** and as much of it as this means that one of them did not read this page at all */
const STRANGERS = 0.5

/** the rows of the first that the second has letter for letter, with a cell somewhere else */
const movedIn = (
  lines: readonly PageLine[],
  own: readonly Row[],
  theirs: readonly Row[],
): readonly MovedDraft[] => {
  const evenly = (row: Row) => row.text.normalize('NFKC').toLowerCase().replaceAll(/\s/gu, '')
  const rows = new Map(theirs.map((row) => [evenly(row), row.cells]))
  return own.flatMap((row, at) => {
    const [ones, others] = [row.cells, rows.get(evenly(row))]
    return ones !== undefined &&
      others?.length === ones.length &&
      others.some(
        (cell, n) => evenly({ ...row, text: cell }) !== evenly({ ...row, text: ones[n]! }),
      )
      ? [{ line: lines[at]!.id, cells: others }]
      : []
  })
}

export const twiceRead = (
  page: number,
  first: readonly ReadLine[],
  second: readonly ReadLine[],
): TwiceRead => {
  const [own, theirs] = [first.map(rowOf), second.map(rowOf)]
  const asRead = heldAgainst(page, own, theirs)
  const ordered = asRead.asked === 0 ? asRead : heldAgainst(page, own, inTheOrderOf(own, theirs))
  const { lines, doubts, apart } = ordered.asked < asRead.asked ? ordered : asRead
  // two that have next to nothing in common say nothing of any place on it
  if (apart > STRANGERS) return { lines, doubts: [], moved: [], unclear: true }
  return {
    lines,
    doubts,
    moved: movedIn(lines, own, theirs),
    unclear: apart > UNCLEAR && doubts.length >= UNCLEAR_LEAST,
  }
}

/** as much of a line as both have to have seen for it to be one */
const AGREED = 0.6

/**
 * The lines of the first that the second saw as well, about as they are
 * written: what models make up where there is nothing to read, each makes up
 * for itself.
 */
export const agreedLines = (
  page: number,
  first: readonly ReadLine[],
  second: readonly ReadLine[],
): readonly PageLine[] => {
  const [own, theirs] = [first.map(rowOf), second.map(rowOf)]
  const [one, other] = [lettersOf(own), lettersOf(inTheOrderOf(own, theirs))]
  if (one.length === 0 || other.length === 0 || Math.max(one.length, other.length) > MOST_LETTERS) {
    return []
  }
  const { matches } = compared(one, other)
  const seen = own.map((_, line) => {
    const letters = one.flatMap(({ said, line: of }, at) =>
      of === line && /[\p{L}\p{N}]/u.test(said) ? [matches[at] !== -1] : [],
    )
    return letters.length > 0 && letters.filter(Boolean).length >= letters.length * AGREED
  })
  return heldAgainst(page, own, theirs).lines.filter((_, line) => seen[line])
}
