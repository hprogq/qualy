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

export interface TwiceRead {
  readonly lines: readonly PageLine[]
  readonly doubts: readonly DoubtDraft[]
  /** how much of what both of them read they read differently, from 0 to 1 */
  readonly apart: number
}

interface Letter {
  readonly said: string
  readonly line: number
  readonly at: number
}

/** a wide letter and a narrow one of the same are the same, and room between them is no letter */
const lettersOf = (lines: readonly ReadLine[]): readonly Letter[] =>
  lines.flatMap(({ text }, line) => {
    let at = 0
    const letters: Letter[] = []
    for (const letter of text) {
      const said = letter.normalize('NFKC')
      if (!/^[\s|]*$/u.test(said)) letters.push({ said, line, at })
      at += letter.length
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

/** a letter that is part of a number or a word, and says little without the rest of it */
const JOINED = /^[\p{Nd}\p{Script=Latin}.%]$/u
const POINTS = /^[\p{P}\p{S}]*$/u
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

export const twiceRead = (
  page: number,
  first: readonly ReadLine[],
  second: readonly ReadLine[],
): TwiceRead => {
  const [one, other] = [lettersOf(first), lettersOf(second)]
  const idOf = (line: number) => `${String(page)}-${String(line + 1)}`
  const cellsOf = (text: string): readonly string[] | undefined => {
    const cells = text.split('|').map((cell) => cell.trim())
    return cells.length > 1 ? cells : undefined
  }
  const plain = (line: ReadLine, at: number, place = line.place): PageLine => {
    const cells = cellsOf(line.text)
    return {
      id: idOf(at),
      text: cells === undefined ? line.text : cells.filter((cell) => cell !== '').join(' '),
      place,
      ...(cells ? { cells } : {}),
    }
  }
  if (one.length === 0 || other.length === 0 || Math.max(one.length, other.length) > MOST_LETTERS) {
    return { lines: first.map((line, at) => plain(line, at)), doubts: [], apart: 0 }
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
  const lines = first.map((line, at) => {
    const own = one.filter((letter) => letter.line === at).length
    const places = [...seats[at]!].flatMap(([there, many]) => {
      const { place } = second[there]!
      return place !== null && many >= Math.max(1, own * 0.2) ? [place] : []
    })
    return plain(line, at, places.length > 0 ? boxOf(places) : line.place)
  })

  const joined: Apart[] = []
  for (const each of apart) {
    const last = joined.at(-1)
    const sameLine =
      last !== undefined && one[last.from]?.line === one[Math.min(each.from, one.length - 1)]?.line
    if (last !== undefined && sameLine && each.from - last.to <= NEAR) {
      joined[joined.length - 1] = { ...last, to: each.to, otherTo: each.otherTo }
    } else joined.push(each)
  }

  const say = (letters: readonly Letter[], lines_: readonly ReadLine[]): string => {
    if (letters.length === 0) return ''
    const [begin, end] = [letters[0]!, letters.at(-1)!]
    // as it is written, with the room it has
    if (begin.line === end.line) {
      return lines_[begin.line]!.text.slice(begin.at, end.at + end.said.length)
    }
    return letters.map(({ said }) => said).join('')
  }

  const doubts: DoubtDraft[] = []
  let odd = 0
  for (const each of joined) {
    let { from, to, otherFrom, otherTo } = each
    const said = [one.slice(from, to), other.slice(otherFrom, otherTo)] as const
    if (said.every((letters) => POINTS.test(letters.map((letter) => letter.said).join(''))))
      continue
    // a stretch only one of them saw says something of the other, not of the page
    const longest = Math.max(to - from, otherTo - otherFrom)
    if ((to > from && otherTo > otherFrom) || longest <= SLIP) odd += longest
    // half a number is no reading of it
    const within = (i: number) =>
      one[i] !== undefined && one[i]!.line === one[Math.min(from, one.length - 1)]!.line
    while (
      from > 0 &&
      otherFrom > 0 &&
      within(from - 1) &&
      JOINED.test(one[from - 1]!.said) &&
      one[from - 1]!.said === other[otherFrom - 1]!.said &&
      [one[from], other[otherFrom]].some(
        (letter) => letter !== undefined && JOINED.test(letter.said),
      )
    ) {
      from -= 1
      otherFrom -= 1
    }
    while (
      to < one.length &&
      otherTo < other.length &&
      within(to) &&
      JOINED.test(one[to]!.said) &&
      one[to]!.said === other[otherTo]!.said &&
      [one[to - 1], other[otherTo - 1]].some(
        (letter) => letter !== undefined && JOINED.test(letter.said),
      )
    ) {
      to += 1
      otherTo += 1
    }
    // what only the second saw stands after the letter before it
    const seat = one[Math.min(from, one.length - 1)]!
    const line =
      from < one.length && (to > from || from === 0 || seat.at > 0)
        ? seat.line
        : one[from - 1]!.line
    const text = lines[line]!.text
    const reading = say(
      one.slice(from, to).filter((letter) => letter.line === line),
      lines,
    )
    const at =
      to > from
        ? text.indexOf(reading, Math.max(0, one[from]!.at - 2))
        : from > 0 && one[from - 1]!.line === line
          ? one[from - 1]!.at + one[from - 1]!.said.length
          : 0
    const start = at === -1 ? 0 : at
    doubts.push({
      line: idOf(line),
      before: text.slice(Math.max(0, start - AROUND), start),
      after: text.slice(start + reading.length, start + reading.length + AROUND),
      readings: [reading, say(other.slice(otherFrom, otherTo), second)],
    })
  }
  return { lines, doubts, apart: odd / one.length }
}
