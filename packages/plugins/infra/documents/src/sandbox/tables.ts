import type { Place } from '../document.ts'

// Tables as they are ruled on a page.
//
// Which cell some words are in is drawn: by the lines around them, however
// many lines the words themselves take, and across every row and column a
// cell was made to span. Only where nothing is ruled is it left to the gaps
// between the words.

/** a straight line on the page, across or down */
export interface Rule {
  readonly across: boolean
  /** how far down a line across stands, and how far in a line down */
  readonly at: number
  readonly from: number
  readonly to: number
}

/** words on a page, before they are made into lines */
export interface Part {
  readonly text: string
  readonly place: Place
  readonly block: number
  readonly size?: number
  readonly face?: string
  readonly bold?: boolean
}

export interface Row {
  readonly cells: readonly string[]
  readonly place: Place
}

export interface Table {
  readonly rows: readonly Row[]
  /** the words that are in it */
  readonly parts: ReadonlySet<Part>
}

/** a page with more lines than this is a drawing */
const MOST_RULES = 4_000
/** as near as two lines may be and still be one drawn twice, in thousandths */
const SAME = 4
/** a column or a row narrower than this is the room between two lines */
const NARROW = 5

/** lines that go on from one another, as one */
const whole = (rules: readonly Rule[]): readonly Rule[] => {
  const sorted = rules.toSorted((a, b) => a.at - b.at || a.from - b.from)
  const seats: Rule[][] = []
  for (const rule of sorted) {
    const seat = seats.at(-1)
    if (seat !== undefined && rule.at - seat[0]!.at < SAME) seat.push(rule)
    else seats.push([rule])
  }
  return seats.flatMap((seat) => {
    const joined: Rule[] = []
    for (const rule of seat.toSorted((a, b) => a.from - b.from)) {
      const last = joined.at(-1)
      if (last !== undefined && rule.from <= last.to + SAME) {
        joined[joined.length - 1] = { ...last, to: Math.max(last.to, rule.to) }
      } else joined.push({ ...rule, at: seat[0]!.at })
    }
    return joined
  })
}

const meets = (across: Rule, down: Rule) =>
  down.at >= across.from - SAME &&
  down.at <= across.to + SAME &&
  across.at >= down.from - SAME &&
  across.at <= down.to + SAME

/** the lines that hang together, each group one table */
const groups = (rules: readonly Rule[]): readonly (readonly Rule[])[] => {
  const across = rules.filter((rule) => rule.across)
  const down = rules.filter((rule) => !rule.across)
  const group = new Map<Rule, number>()
  let many = 0
  const reach = (rule: Rule) => {
    const open = [rule]
    while (open.length > 0) {
      const one = open.pop()!
      if (group.has(one)) continue
      group.set(one, many)
      open.push(
        ...(one.across ? down.filter((d) => meets(one, d)) : across.filter((a) => meets(a, one))),
      )
    }
  }
  for (const rule of rules) {
    if (group.has(rule)) continue
    reach(rule)
    many += 1
  }
  return Array.from({ length: many }, (_, n) => rules.filter((rule) => group.get(rule) === n))
}

/** where the lines of one direction stand, those drawn twice once */
const seatsOf = (rules: readonly Rule[]): readonly number[] => {
  const seats: number[] = []
  for (const at of rules.map((rule) => rule.at).toSorted((a, b) => a - b)) {
    if (seats.length === 0 || at - seats.at(-1)! >= NARROW) seats.push(at)
  }
  return seats
}

const WIDE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\u3000-\u303f\uff00-\uffef]/u

/** the words of a cell, its lines put together where they ran to its edge */
const wordsOf = (parts: readonly Part[], right: number): string => {
  const lines: { text: string; place: Place }[] = []
  for (const { text, place } of parts.toSorted((a, b) => a.place[1] - b.place[1])) {
    const last = lines.at(-1)
    const beside = last !== undefined && (place[1] + place[3]) / 2 < last.place[3]
    if (!beside) {
      lines.push({ text, place })
      continue
    }
    const first = last.place[0] <= place[0]
    const [one, other] = first ? [last.text, text] : [text, last.text]
    last.text = `${one} ${other}`
    last.place = [
      Math.min(last.place[0], place[0]),
      last.place[1],
      Math.max(last.place[2], place[2]),
      Math.max(last.place[3], place[3]),
    ]
  }
  return lines.reduce((all, { text, place }, at) => {
    const before = lines[at - 1]
    if (before === undefined) return text
    const letter = (place[2] - place[0]) / Math.max(1, [...text].length)
    const ran = before.place[2] + letter * 2.5 > right
    if (!ran) return `${all}\n${text}`
    return WIDE.test(all.at(-1) ?? '') || WIDE.test(text[0] ?? '') ? all + text : `${all} ${text}`
  }, '')
}

const tableOf = (rules: readonly Rule[], parts: readonly Part[]): Table | null => {
  const across = rules.filter((rule) => rule.across)
  const down = rules.filter((rule) => !rule.across)
  const [xs, ys] = [seatsOf(down), seatsOf(across)]
  const [columns, rows] = [xs.length - 1, ys.length - 1]
  // one box is a frame around words, and says nothing of columns
  if (columns < 2 || rows < 1) return null
  const between = (lines: readonly Rule[], at: number, from: number, to: number) => {
    const middle = (from + to) / 2
    return lines.some(
      (line) => Math.abs(line.at - at) < NARROW && line.from <= middle && line.to >= middle,
    )
  }
  // cells nothing is drawn between are one cell
  const cell = Array.from({ length: rows * columns }, (_, n) => n)
  const top = (n: number): number => (cell[n] === n ? n : top(cell[n]!))
  const join = (a: number, b: number) => {
    const [one, other] = [top(a), top(b)]
    cell[Math.max(one, other)] = Math.min(one, other)
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const n = r * columns + c
      if (c + 1 < columns && !between(down, xs[c + 1]!, ys[r]!, ys[r + 1]!)) join(n, n + 1)
      if (r + 1 < rows && !between(across, ys[r + 1]!, xs[c]!, xs[c + 1]!)) join(n, n + columns)
    }
  }
  const inside = new Map<number, Part[]>()
  const held = new Set<Part>()
  for (const part of parts) {
    const [x, y] = [(part.place[0] + part.place[2]) / 2, (part.place[1] + part.place[3]) / 2]
    const c = xs.findLastIndex((at) => at <= x)
    const r = ys.findLastIndex((at) => at <= y)
    if (c < 0 || c >= columns || r < 0 || r >= rows) continue
    const n = top(r * columns + c)
    inside.set(n, [...(inside.get(n) ?? []), part])
    held.add(part)
  }
  const rightOf = (n: number) => {
    const last = cell.findLastIndex((_, at) => top(at) === n)
    return xs[(last % columns) + 1]!
  }
  const words = new Map([...inside].map(([n, some]) => [n, wordsOf(some, rightOf(n))] as const))
  const grid = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: columns }, (_, c) => words.get(top(r * columns + c)) ?? ''),
  )
  const kept = Array.from({ length: columns }, (_, c) => grid.some((row) => row[c] !== ''))
  return {
    parts: held,
    rows: grid.flatMap((row, r): readonly Row[] =>
      row.every((one) => one === '')
        ? []
        : [
            {
              cells: row.filter((_, c) => kept[c]),
              place: [xs[0]!, ys[r]!, xs[columns]!, ys[r + 1]!],
            },
          ],
    ),
  }
}

export const tablesOf = (rules: readonly Rule[], parts: readonly Part[]): readonly Table[] => {
  if (rules.length === 0 || rules.length > MOST_RULES) return []
  const lines = [
    ...whole(rules.filter((rule) => rule.across)),
    ...whole(rules.filter((rule) => !rule.across)),
  ]
  return groups(lines).flatMap((group) => {
    const table = tableOf(group, parts)
    return table === null || table.rows.length < 2 || table.parts.size === 0 ? [] : [table]
  })
}
