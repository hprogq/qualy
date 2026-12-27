import { columnProperty } from '@qualy/ui/use-column-widths'
import { gridStyles as g } from './grid-styles.ts'

/** a table's own width of a column, or what the column asks for by itself */
export const sizeOf = (table: string, column: string) => {
  const kept = columnProperty(table, column)
  return g.sized(`var(${kept}, auto)`, `var(${kept}, none)`)
}
