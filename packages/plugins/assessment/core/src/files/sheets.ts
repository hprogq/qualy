import { Effect, Semaphore } from 'effect'
import type { CellKind, CellValue, SheetColumn, WorkbookWriter } from '@qualy/spreadsheet'
import { ExportTooLarge } from '../errors.ts'

// What every file somebody takes out of a round is written with: a table's
// columns by what a row says in them, its rows read and written a few hundred
// at a time, so that a round of tens of thousands is a file and not a wait
// for everybody else.

/** as many rows as one file holds: past this somebody narrows the list first */
export const EXPORTED_MOST = 50_000
/** as many rows as are read, and written, at once */
const AT_ONCE = 500

/** how many files are being made at a time in the whole process; the next one waits its turn */
export const filesAtOnce = Semaphore.makeUnsafe(2)

/** a column of a sheet, and what a row says in it */
export interface ExportColumn<Row> extends SheetColumn {
  readonly value: (row: Row) => CellValue
}

/** how wide a column stands for what is in it: a letter is one, and a Chinese character two */
const widthOf = (header: string, least: number) =>
  Math.min(48, Math.max(least, [...header].reduce((sum, one) => sum + (one > '⺀' ? 2 : 1), 0) + 3))

export const column = <Row>(
  header: string,
  kind: CellKind,
  least: number,
  value: (row: Row) => CellValue,
): ExportColumn<Row> => ({ header, kind, width: widthOf(header, least), value })

/** a wall clock as a sheet keeps it, by the clock the round is run by and whatever its reader's language */
export const momentsIn = (timezone: string) => {
  const clock = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    dateStyle: 'short',
    timeStyle: 'short',
  })
  return (at: number | null): string | null => (at === null ? null : clock.format(at))
}

export const chunksOf = <One>(all: readonly One[]): readonly (readonly One[])[] =>
  Array.from({ length: Math.ceil(all.length / AT_ONCE) }, (_, at) =>
    all.slice(at * AT_ONCE, (at + 1) * AT_ONCE),
  )

export const tooLarge = (many: number) =>
  many > EXPORTED_MOST
    ? Effect.fail(new ExportTooLarge({ many, most: EXPORTED_MOST }))
    : Effect.void

/** a sheet of these rows, read a few hundred at a time */
export const writeSheet = <One, Row, E, R>(
  book: WorkbookWriter,
  name: string,
  columns: readonly ExportColumn<Row>[],
  all: readonly One[],
  read: (some: readonly One[]) => Effect.Effect<readonly Row[], E, R>,
) =>
  Effect.gen(function* () {
    const sheet = book.sheet(name, columns)
    for (const some of chunksOf(all)) {
      for (const row of yield* read(some)) sheet.row(columns.map(({ value }) => value(row)))
      yield* Effect.promise(() => book.pause())
    }
    sheet.close()
  })
