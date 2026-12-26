import { PassThrough } from 'node:stream'
import { setImmediate as breathe } from 'node:timers/promises'
import ExcelJS from 'exceljs'

// Rows in, a workbook's bytes out - and nothing about what any of it means.
//
// Written a row at a time and let go of as it is written, so a table of tens
// of thousands of rows costs what its file costs and not what its cells would
// as objects. A cell is what it is said to be: words stay words, whatever a
// spreadsheet would like to read in them - a number with zeros before it is
// somebody's identifier, and one that begins with an equals sign is not a
// formula.

/** `share` is a part of one, which a reader is shown in per cent */
export type CellKind = 'text' | 'number' | 'amount' | 'share' | 'date' | 'moment'

export interface SheetColumn {
  readonly header: string
  readonly kind: CellKind
  /** in characters of the sheet's own type */
  readonly width: number
}

/**
 * What a cell holds: words, a figure, a calendar day as `YYYY-MM-DD`, or the
 * clock on somebody's wall as `YYYY-MM-DD HH:mm`. Null leaves it empty.
 */
export type CellValue = string | number | null

export interface SheetWriter {
  readonly row: (cells: readonly CellValue[]) => void
  /** nothing more is written to it; the next one may be begun */
  readonly close: () => void
}

export interface WorkbookWriter {
  /** the sheets are written one after another, each closed before the next is begun */
  readonly sheet: (name: string, columns: readonly SheetColumn[]) => SheetWriter
  /** lets everything else in the process have its turn; to be called between a few hundred rows */
  readonly pause: () => Promise<void>
  readonly finish: () => Promise<Uint8Array>
}

const FORMAT: Readonly<Partial<Record<CellKind, string>>> = {
  text: '@',
  amount: '0.00',
  share: '0.0%',
  date: 'yyyy-mm-dd',
  moment: 'yyyy-mm-dd hh:mm',
}

/** the most characters a cell holds; what a person wrote longer than that is cut there */
const CELL_MOST = 32_767

const NAME_MOST = 31

/**
 * The name of a sheet as the format takes it: none of the characters it keeps
 * for itself, no longer than it allows, and none twice in one book.
 */
export const sheetNameOf = (name: string, taken: ReadonlySet<string>): string => {
  const plain =
    [
      ...name
        .replace(/[[\]:*?/\\]/g, ' ')
        .trim()
        .replace(/^'+|'+$/g, ''),
    ]
      .slice(0, NAME_MOST)
      .join('')
      .trim() || 'Sheet'
  const free = (said: string) => !taken.has(said.toLowerCase())
  if (free(plain)) return plain
  for (let more = 2; ; more += 1) {
    const tail = ` (${String(more)})`
    const said = `${[...plain].slice(0, NAME_MOST - tail.length).join('')}${tail}`
    if (free(said)) return said
  }
}

/** a day or a wall clock as the serial number a spreadsheet keeps; words that are neither stay words */
const instantOf = (said: string): Date | null => {
  const at = Date.parse(`${said.length > 10 ? said.replace(' ', 'T') : `${said}T00:00`}:00Z`)
  return Number.isNaN(at) ? null : new Date(at)
}

const cellOf = (kind: CellKind, value: CellValue): ExcelJS.CellValue => {
  if (value === null || value === '') return null
  if (kind === 'date' || kind === 'moment') return instantOf(String(value)) ?? String(value)
  if (kind === 'text') return String(value).slice(0, CELL_MOST)
  const figure = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(figure) ? figure : String(value)
}

export const makeWorkbook = (): WorkbookWriter => {
  const out = new PassThrough()
  const parts: Uint8Array[] = []
  out.on('data', (part: Uint8Array) => parts.push(part))
  const ended = new Promise<void>((resolve, reject) => {
    out.once('end', resolve)
    out.once('error', reject)
  })
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: out,
    useStyles: true,
    useSharedStrings: false,
  })
  const taken = new Set<string>()
  return {
    sheet: (name, columns) => {
      const said = sheetNameOf(name, taken)
      taken.add(said.toLowerCase())
      const sheet = book.addWorksheet(said, { views: [{ state: 'frozen', ySplit: 1 }] })
      sheet.columns = columns.map(({ kind, width }) => ({
        width,
        ...(FORMAT[kind] === undefined ? {} : { style: { numFmt: FORMAT[kind] } }),
      }))
      const head = sheet.addRow(columns.map(({ header }) => header))
      head.font = { bold: true }
      head.commit()
      return {
        row: (cells) =>
          sheet.addRow(columns.map(({ kind }, at) => cellOf(kind, cells[at] ?? null))).commit(),
        close: () => sheet.commit(),
      }
    },
    pause: () => breathe(),
    finish: async () => {
      await book.commit()
      await ended
      return new Uint8Array(Buffer.concat(parts))
    },
  }
}
