import { blockOfText, type Block } from './table-text.ts'

// What a paste carries, as cells.
//
// Word and Excel both hand over the table itself beside its text. The table
// is read first, because only it says which cells were merged; the text is
// what there is where something else was copied.

export type { Block } from './table-text.ts'

/**
 * The first table of what was copied as html, with every merged cell said in
 * each of the places it covers; null where there is no table in it.
 */
export const blockOfHtml = (html: string): Block | null => {
  if (!/<table/i.test(html)) return null
  const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table')
  if (table === null) return null
  const rows: string[][] = []
  for (const [down, row] of [...table.rows].entries()) {
    rows[down] ??= []
    let across = 0
    for (const cell of row.cells) {
      while (rows[down][across] !== undefined) across += 1
      const words = (cell.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
      for (
        let below = 0;
        below < Math.min(cell.rowSpan || 1, table.rows.length - down);
        below += 1
      ) {
        rows[down + below] ??= []
        for (let beside = 0; beside < cell.colSpan; beside += 1) {
          rows[down + below]![across + beside] = words
        }
      }
      across += cell.colSpan
    }
  }
  return rows.map((row) => Array.from(row, (cell) => cell ?? ''))
}

/** the cells of a paste, whichever way it carries them */
export const blockOf = (data: DataTransfer): Block =>
  blockOfHtml(data.getData('text/html')) ?? blockOfText(data.getData('text/plain'))
