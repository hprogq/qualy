// Where things stand on the paper a score table is written on.
//
// A place is spelled as one word, "row:column": the amounts by row and column
// from 0, the names of the rows in the column before them, the names of the
// columns in the row above, and what the columns are told apart by over that.
// Every cell wears its word, which is how a problem finds its cell, and the
// hand the next one.

export const cellAt = (row: number, column: number): string => `${row}:${column}`

/** the names of the two conditions */
export const TITLE_CELLS = [cellAt(-1, -1), cellAt(-2, 0)] as const

/** the name of one option: at the head of its row, or over its column */
export const nameCell = (axis: number, option: number): string =>
  axis === 0 ? cellAt(option, -1) : cellAt(-1, option)

/** the key of what can be done to one option, and to a whole condition */
export const optionKey = (axis: number, option: number): string =>
  axis === 0 ? `${option}:key` : `-1:key${option}`
export const conditionKey = (axis: number): string => (axis === 0 ? '-1:key' : '-2:key')

export const isKey = (place: string): boolean => place.includes('key')

/** the row and the column a cell or a key belongs to */
export const placeOf = (place: string): { readonly row: number; readonly column: number } => {
  const [, row, column] = /^(-?\d+):(?:key)?(-?\d*)$/.exec(place)!
  // what the columns are told apart by belongs to the row of their names
  return { row: Math.max(Number(row), -1), column: Number(column) }
}
