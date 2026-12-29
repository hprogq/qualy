import { Effect } from 'effect'
import type { Opened, Place } from '@qualy/plugin-documents/document'
import { makeWorkbook } from '@qualy/spreadsheet'
import { column, filesAtOnce, writeSheet } from '@qualy/spreadsheet/sheets'
import type { Principal } from '@qualy/rbac-contract'
import type { LibraryContext } from '../charters/context.ts'
import { db } from '../charters/db.ts'
import { picturesOf } from '../charters/drawing.ts'
import { DictionaryNotFound } from '../errors.ts'
import type { DictionaryAccess } from './access.ts'
import { type Column, fit } from './columns.ts'
import { pageOfRows, type RowRecord } from './db.ts'

// The files a dictionary was made of, for whoever keeps it: to have them, and
// to hold what stands on their pages against the rows. And the way back, a
// dictionary as a workbook.

export interface SourceLine {
  readonly text: string
  readonly place: Place | null
  readonly cells?: readonly string[]
}

/** a place in a line that two models read differently */
export interface SourceDoubt {
  /** which line of the page it is in, from 0 */
  readonly at: number
  readonly before: string
  readonly after: string
  readonly readings: readonly [string, string]
}

/** a page of a file as it was read, without how it is set */
export interface SourcePage {
  readonly number: number
  readonly width: number | null
  readonly height: number | null
  readonly lines: readonly SourceLine[]
  /** it is a picture, and nobody has read it yet */
  readonly unread?: true
  /** it is a picture, and models have read it */
  readonly read?: true
  readonly doubts?: readonly SourceDoubt[]
  /** its rows that the second reader put into other cells */
  readonly moved?: readonly { readonly at: number; readonly cells: readonly string[] }[]
}

/** what stands on the pages of a file; null for one that is a flow of words or a workbook */
export const pagesIn = (opened: Opened): readonly SourcePage[] | null =>
  opened._tag !== 'pages'
    ? null
    : opened.pages.map(({ number, width, height, lines, wordless }) => ({
        number,
        width,
        height,
        // the words a picture was given by some other program are not to be relied on
        lines:
          wordless !== null
            ? []
            : lines.map(({ text, place, cells }) => ({
                text,
                place,
                ...(cells === undefined ? {} : { cells }),
              })),
        ...(wordless === null ? {} : { unread: true as const }),
      }))

export interface Source {
  readonly fileName: string
  readonly pages: readonly (SourcePage & {
    /** what it looks like, as a file; null until it was drawn */
    readonly pictureId: string | null
  })[]
}

/** a dictionary written into a workbook, and what the file is called */
export interface Workbook {
  readonly bytes: Uint8Array
}

export interface SourceMethods {
  /** what stands on the pages of a file somebody brought into it */
  readonly source: (
    as: Principal,
    id: string,
    attachmentId: string,
  ) => Effect.Effect<Source, DictionaryNotFound>
  /** which of some files are of a dictionary this person keeps: what was brought in, or a page of it */
  readonly sourcesAmong: (
    as: Principal,
    id: string,
    asked: readonly string[],
  ) => Effect.Effect<readonly string[]>
  /** the rows of an edition as a workbook of one sheet */
  readonly workbook: (
    as: Principal,
    id: string,
    editionId: string | undefined,
  ) => Effect.Effect<Workbook, DictionaryNotFound>
}

/** a number is one in the sheet as well; whatever else a cell says it says there as it was written */
const written = ({ key, kind, options }: Column, { cells }: RowRecord): string | number | null => {
  const said = cells[key] ?? ''
  if (said === '') return null
  if (kind !== 'number') return said
  const { value, fits } = fit(kind, said, options)
  return fits ? Number(value) : said
}

const WIDEST_ASKED = 200

export const makeSources = (
  { withDb }: LibraryContext,
  { seen, readable }: DictionaryAccess,
): SourceMethods => {
  /** the files of a dictionary are its keepers' alone: they may say more than its rows */
  const filesFor = Effect.fnUntraced(function* (as: Principal, id: string) {
    const { keeps } = yield* seen(as, id)
    if (!keeps) return yield* new DictionaryNotFound()
    return yield* db.query((k) =>
      k
        .selectFrom('DictionaryImport')
        .select(['attachmentId', 'fileName', 'pages'])
        .where('tenantId', '=', as.tenantId)
        .where('dictionaryId', '=', id)
        .where('appliedTo', 'is not', null)
        .execute(),
    )
  })

  return {
    source: Effect.fn('Dictionaries.source')((as, id, attachmentId) =>
      withDb(
        Effect.gen(function* () {
          const file = (yield* filesFor(as, id)).find((one) => one.attachmentId === attachmentId)
          if (file === undefined) return yield* new DictionaryNotFound()
          const pictures = yield* picturesOf(as.tenantId, attachmentId)
          return {
            fileName: file.fileName,
            pages: ((file.pages ?? []) as readonly SourcePage[]).map(
              ({ number, width, height, lines }) => ({
                number,
                width,
                height,
                lines,
                pictureId: pictures.get(number) ?? null,
              }),
            ),
          }
        }),
      ),
    ),

    sourcesAmong: Effect.fn('Dictionaries.sourcesAmong')((as, id, asked) =>
      withDb(
        Effect.gen(function* () {
          const own = new Set((yield* filesFor(as, id)).map(({ attachmentId }) => attachmentId))
          for (const attachmentId of [...own]) {
            for (const picture of (yield* picturesOf(as.tenantId, attachmentId)).values()) {
              own.add(picture)
            }
          }
          return asked.slice(0, WIDEST_ASKED).filter((one) => own.has(one))
        }).pipe(Effect.catchTag('ASSESSMENT_DICTIONARY_NOT_FOUND', () => Effect.succeed([]))),
      ),
    ),

    workbook: Effect.fn('Dictionaries.workbook')(function* (as, id, editionId) {
      const edition = yield* withDb(readable(as, id, editionId))
      return yield* filesAtOnce.withPermits(1)(
        Effect.gen(function* () {
          const rows = yield* withDb(
            pageOfRows(as.tenantId, edition, { search: '', limit: edition.rows, offset: 0 }),
          )
          const book = makeWorkbook()
          yield* writeSheet(
            book,
            edition.name,
            edition.columns.map((one) =>
              column<RowRecord>(one.name, one.kind === 'number' ? 'number' : 'text', 14, (row) =>
                written(one, row),
              ),
            ),
            rows,
            (some) => Effect.succeed(some),
          )
          return { bytes: yield* Effect.promise(() => book.finish()) }
        }),
      )
    }),
  }
}
