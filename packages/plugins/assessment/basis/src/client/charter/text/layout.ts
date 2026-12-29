import type { Row } from './state.ts'

// How far in each clause of a text stands on the page: a number hangs before
// its words, and what stands under a clause begins where its words do. The
// numbers of those side by side take the same room, so that their words do
// not begin here and there.

/** where the number of a clause begins, and how much room it has before the words, in pixels */
export interface Seat {
  readonly from: number
  readonly room: number
  /** in how many clauses it stands */
  readonly deep: number
}

const WIDE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\u3000-\u303f\uff00-\uffef]/u
/** half a letter as wide as it is high, at the size the text is set in */
const HALF = 7.4
/** room between a number and its words */
const GAP = 12
const LEAST = 24
/** a number longer than this stands over its words and pushes nothing aside */
const MOST = 132

/** full-width brackets have air on their outer side, which is no part of the number */
const AIR = /^[（〔【「《]|[）〕】」》、．]$/gu

const wide = (label: string) =>
  ([...label].reduce((sum, letter) => sum + (WIDE.test(letter) ? 2 : 1), 0) -
    (label.match(AIR)?.length ?? 0)) *
  HALF

export const seatsOf = (
  rows: readonly Pick<Row, 'kind' | 'depth' | 'label'>[],
): readonly Seat[] => {
  /** what each clause stands in: the place of that one, and which run of those beside it it is of */
  const over: (number | null)[] = []
  const open: number[] = []
  for (const [at, { depth }] of rows.entries()) {
    while (open.length > 0 && rows[open.at(-1)!]!.depth >= depth) open.pop()
    over.push(open.at(-1) ?? null)
    open.push(at)
  }
  const rooms = new Map<number | null, number>()
  /** articles stand alike in every chapter */
  const groupOf = (at: number) => {
    const host = over[at]!
    return host === null || rows[host]!.kind === 'section' ? null : host
  }
  for (const [at, { kind, label }] of rows.entries()) {
    if (kind === 'section' || label === '') continue
    const group = groupOf(at)
    rooms.set(group, Math.max(rooms.get(group) ?? LEAST, Math.min(MOST, wide(label) + GAP)))
  }
  const seats: Seat[] = []
  for (const [at, { kind, label }] of rows.entries()) {
    const group = groupOf(at)
    const host = group === null ? null : seats[group]!
    const from = host === null ? 0 : host.from + host.room
    seats.push({
      from: Math.round(from),
      room: kind === 'section' || label === '' ? 0 : Math.round(rooms.get(group) ?? LEAST),
      deep: host === null ? 0 : host.deep + 1,
    })
  }
  return seats
}
