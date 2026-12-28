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
    if (/^\|(?:\s*:?-{3,}:?\s*\|)+$/u.test(line)) continue
    const last = parts.at(-1)
    if (last?.kind === 'table') last.rows.push(cellsOf(line))
    else parts.push({ kind: 'table', rows: [cellsOf(line)] })
  }
  return parts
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
