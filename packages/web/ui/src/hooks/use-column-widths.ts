import { useSyncExternalStore } from 'react'
import { keptColumnWidths, onColumnWidths } from '../lib/column-widths.ts'

export {
  COLUMN_LEAST,
  COLUMN_MOST,
  columnProperty,
  columnWidth,
  keepColumnWidths,
  letColumnWidthGo,
  spareProperty,
  spareWidth,
} from '../lib/column-widths.ts'

/** whether a reader made any column of this table as wide as they wanted; a server cannot know */
export const useColumnsSized = (table: string): boolean =>
  useSyncExternalStore(
    onColumnWidths,
    () => keptColumnWidths(table) !== undefined,
    () => false,
  )
