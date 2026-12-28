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
