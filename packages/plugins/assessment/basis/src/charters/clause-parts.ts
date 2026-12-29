// What a clause says cut into its paragraphs and its tables, which are written
// a row to a line with the head parted from the rest.

export type Part =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'table'; readonly rows: readonly (readonly string[])[] }

const cellsOf = (row: string): readonly string[] =>
  row
    .replace(/^\|\s?|\s?\|\s*$/gu, '')
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim().replaceAll('\\|', '|').replaceAll('<br>', '\n'))

/** what a clause says in paragraphs and tables; the line that parts the head of a table is neither */
export const partsOf = (body: string): readonly Part[] => {
  const parts: (Part & { rows?: (readonly string[])[] })[] = []
  for (const line of body.split('\n')) {
    if (!line.startsWith('|')) {
      if (line.trim() !== '') parts.push({ kind: 'text', text: line })
      continue
    }
    if (isRule(line)) continue
    const last = parts.at(-1)
    if (last?.kind === 'table') last.rows.push(cellsOf(line))
    else parts.push({ kind: 'table', rows: [cellsOf(line)] })
  }
  return parts
}

/** a stretch of a clause that is written on by itself: paragraphs one after another, or one table */
export type Block =
  | { readonly kind: 'text'; readonly text: string; readonly from: number; readonly to: number }
  | {
      readonly kind: 'table'
      readonly rows: readonly (readonly string[])[]
      readonly from: number
      readonly to: number
    }

const isRule = (line: string) => /^\|(?:\s*:?-{3,}:?\s*\|)+$/u.test(line)

/** what a clause says as it is written on, each stretch with where it stands in the whole */
export const blocksOf = (body: string): readonly Block[] => {
  const blocks: { kind: Block['kind']; from: number; to: number; lines: string[] }[] = []
  let from = 0
  for (const line of body.split('\n')) {
    const to = from + line.length
    const kind = line.startsWith('|') ? 'table' : 'text'
    const last = blocks.at(-1)
    if (last?.kind === kind) {
      last.to = to
      last.lines.push(line)
    } else blocks.push({ kind, from, to, lines: [line] })
    from = to + 1
  }
  return blocks.map(({ kind, lines, ...where }) =>
    kind === 'text'
      ? { kind, ...where, text: lines.join('\n') }
      : { kind, ...where, rows: lines.filter((line) => !isRule(line)).map(cellsOf) },
  )
}

const written = (cell: string) => cell.trim().replaceAll('|', '\\|').replaceAll('\n', '<br>')

/** rows as a clause keeps them, the first of them its head */
export const tableOf = (rows: readonly (readonly string[])[]): string => {
  const [head = [], ...rest] = rows
  const line = (cells: readonly string[]) => `| ${cells.map(written).join(' | ')} |`
  return [line(head), `|${' --- |'.repeat(head.length)}`, ...rest.map(line)].join('\n')
}

/** a cell as it is seen: with those beside it and under it that say the same because they are one */
export interface Seen {
  readonly text: string
  readonly across: number
  readonly down: number
}

/** fewer letters may be the same in two cells side by side: 是, 合格 */
const JOINED_LEAST = 3
const FIGURE = /^[\s\d.,:：%％+\-–—~～/（）()]*$/u

/** how many of its rows are its head: two where the first of them has cells that are one with others under them */
export const headsOf = (rows: readonly (readonly string[])[]): number => {
  const [first = []] = rows
  const doubled = first.some((cell, n) => cell !== '' && cell === first[n - 1])
  return Math.min(rows.length, doubled && first.length > 1 ? 2 : 1)
}

/**
 * A table as it looked before its cells were taken one by one: what several
 * cells share is said in each of them. In the head any two side by side are
 * one where they say the same; further down only words are, side by side or
 * one row after another as long as what stands before them is one as well.
 * Figures and words of a letter or two are the same by chance.
 */
export const seenOf = (
  rows: readonly (readonly string[])[],
): readonly (readonly (Seen | null)[])[] => {
  const heads = headsOf(rows)
  // two columns that are one in some row are so in all the rows in which they say the same
  const joined = new Set(
    rows
      .slice(heads)
      .flatMap((row) =>
        row.flatMap((cell, n) =>
          cell === row[n + 1] && !FIGURE.test(cell) && [...cell].length >= JOINED_LEAST ? [n] : [],
        ),
      ),
  )
  const taken = rows.map((row) => row.map(() => false))
  const seen = rows.map((row) => row.map((): Seen | null => null))
  /** how many rows one after another say the same here, and before it */
  const downOf = (at: number, n: number): number => {
    const cell = rows[at]![n]!
    if (cell === '' || FIGURE.test(cell)) return 1
    let many = 1
    while (
      at + many < rows.length &&
      (at >= heads || at + many < heads) &&
      rows[at + many]![n] === cell &&
      rows[at + many]!.slice(0, n).every(
        (other, k) => other === rows[at]![k] && !FIGURE.test(other),
      )
    ) {
      many += 1
    }
    return many
  }
  for (const [at, row] of rows.entries()) {
    const whole = row.length > 1 && row[0] !== '' && row.every((cell) => cell === row[0])
    for (const [n, text] of row.entries()) {
      if (taken[at]![n]) continue
      let across = 1
      const joins = whole || at < heads || (!FIGURE.test(text) && joined.has(n))
      if (text !== '' && joins) {
        while (row[n + across] === text) across += 1
      }
      /** the same stretch of the row under it is one with this as well, in a head of two rows */
      const deep =
        !whole &&
        at + 1 < heads &&
        rows[at + 1]!.slice(n, n + across).every((cell) => cell === text) &&
        rows[at + 1]![n + across] !== text
      const down = across > 1 ? (deep ? 2 : 1) : downOf(at, n)
      for (let y = at; y < at + down; y += 1) {
        for (let x = n; x < n + across; x += 1) if (taken[y]?.[x] === false) taken[y]![x] = true
      }
      seen[at]![n] = { text, across, down }
    }
  }
  return seen
}

/** the columns that hold figures, which stand under one another by their last ones */
export const figuresIn = (rows: readonly (readonly string[])[]): ReadonlySet<number> => {
  const [first = [], ...rest] = rows
  return new Set(
    first.flatMap((_, n) => {
      const said = rest.map((row) => row[n] ?? '').filter((cell) => cell !== '')
      const figures = said.filter((cell) => FIGURE.test(cell) && /\d/u.test(cell))
      return said.length > 0 && figures.length >= said.length * 0.6 ? [n] : []
    }),
  )
}

type Rows = readonly (readonly string[])[]
interface Holds {
  readonly id: string
  readonly kind: 'section' | 'clause'
  readonly label: string
  readonly topic: string
  readonly topicDrafted: boolean
  readonly body: string
}

const flat = (cell: string) => cell.replace(/\s+/gu, ' ').trim()
const sameRow = (one: readonly string[] | undefined, other: readonly string[] | undefined) =>
  one?.join('|') === other?.join('|')

/** the longest table a clause has in it, where any has a row under its head */
const tableIn = (body: string): Rows | null =>
  partsOf(body).reduce<Rows | null>(
    (best, part) =>
      part.kind === 'table' && part.rows.length > (best?.length ?? 1) ? part.rows : best,
    null,
  )

/** whether it is nothing but some rows of a table too long for one clause, called as they begin */
const isCut = ({ label, topic, topicDrafted, body }: Holds, rows: Rows): boolean => {
  const begin = rows.slice(1).flatMap((row) => row.slice(0, 2).map(flat))
  return (
    partsOf(body).length === 1 &&
    [label, topicDrafted ? '' : topic].every((said) => said === '' || begin.includes(said))
  )
}

/**
 * The table that stands in a clause, whole: one that was cut into several
 * clauses is put together again, with its head once over all of it.
 */
export const wholeTable = <C extends Holds>(
  clauses: readonly C[],
  id: string,
): { readonly rows: Rows; readonly parts: readonly C[] } | null => {
  const at = clauses.findIndex((one) => one.id === id)
  const own = at === -1 ? null : tableIn(clauses[at]!.body)
  if (own === null) return null
  const parts = [{ clause: clauses[at]!, rows: own }]
  for (const step of isCut(clauses[at]!, own) ? ([-1, 1] as const) : []) {
    for (let next = at + step; clauses[next]?.kind === 'clause'; next += step) {
      const clause = clauses[next]!
      const rows = tableIn(clause.body)
      // a remark set across the whole of it is no row of it, and has no number
      if (rows === null && clause.label === '') continue
      if (rows === null || !sameRow(rows[0], own[0]) || !isCut(clause, rows)) break
      parts[step === 1 ? 'push' : 'unshift']({ clause, rows })
    }
  }
  const [first, ...rest] = parts
  // the head may be of more lines than one
  const heads = first!.rows.findIndex((row, n) => rest.some(({ rows }) => !sameRow(rows[n], row)))
  return {
    rows: [...first!.rows, ...rest.flatMap(({ rows }) => rows.slice(Math.max(1, heads)))],
    parts: parts.map(({ clause }) => clause),
  }
}

/** a row as it is seen: what is set across the whole of the table stands in it once */
export const cellsSeen = (row: readonly string[]): readonly string[] =>
  row.length > 1 && row[0] !== '' && row.every((cell) => cell === row[0]) ? [row[0]!] : row
