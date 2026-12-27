import { Effect } from 'effect'
import { EXPORTED_MOST } from '@qualy/spreadsheet/sheets'
import { ExportTooLarge } from '../errors.ts'

export {
  chunksOf,
  column,
  EXPORTED_MOST,
  type ExportColumn,
  filesAtOnce,
  momentsIn,
  writeSheet,
} from '@qualy/spreadsheet/sheets'

/** a file of a round holds so many rows at most: past this somebody narrows the list first */
export const tooLarge = (many: number) =>
  many > EXPORTED_MOST
    ? Effect.fail(new ExportTooLarge({ many, most: EXPORTED_MOST }))
    : Effect.void
