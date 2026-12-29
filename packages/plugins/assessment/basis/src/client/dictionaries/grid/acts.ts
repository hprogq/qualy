import type { ReactNode } from 'react'
import type { Row, Sheet } from '../sheet/state.ts'

/** what may be done to a list in the grid; missing where it is only read */
export interface GridActs {
  readonly act: (to: (sheet: Sheet) => Sheet) => void
  readonly undo: () => void
  readonly redo: () => void
  /** adds a row after the last */
  readonly onAdd: () => void
  /** takes a row away from the row itself */
  readonly onRemove?: ((key: string) => void) | undefined
  readonly onAddColumn: () => void
  /** what may be done to a column, or to the rows that are chosen */
  readonly columnMenu: (column: string, close: () => void) => ReactNode
  readonly rowMenu: (rows: readonly Row[], close: () => void) => ReactNode
  /** which of two a cell is to say, where a file has it otherwise */
  readonly offerMenu: (row: Row, column: string, close: () => void) => ReactNode
  /** something was pasted there was no room for */
  readonly onLeft: (many: number) => void
}

/** a place in the grid, measured from the corner of all that is in it */
export interface Seat {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
}

/** a window about some place in the grid, by what it is about */
export type Hanging =
  | { readonly about: 'column'; readonly column: string; readonly seat: Seat }
  | { readonly about: 'rows'; readonly rows: readonly Row[]; readonly seat: Seat }
  | { readonly about: 'offer'; readonly row: Row; readonly column: string; readonly seat: Seat }
