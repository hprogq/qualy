import ExcelJS from 'exceljs'
import { openWorkbook, readTable, sheetsOf } from '@qualy/spreadsheet'

// A list of appointments as a file: the template somebody fills in, and the
// lines of one that comes back. Its columns are found by their headings, so a
// file somebody made themselves, or one another round's appointments were
// taken out to, is read the same way; which person, role and unit is meant is
// the round's to say (importing.ts).

/** the columns, by what they hold; the first three are asked for */
export const COLUMNS = ['number', 'role', 'unit', 'name', 'until', 'note'] as const
export type Column = (typeof COLUMNS)[number]
export const MUST: readonly Column[] = ['number', 'role', 'unit']

export type Headings = Readonly<Record<Column, string>>

export interface ImportedLine {
  /** the line of the sheet it stands on */
  readonly line: number
  readonly cells: Readonly<Record<Column, string>>
}

export type ReadLines =
  | { readonly lines: readonly ImportedLine[] }
  | { readonly missing: readonly Column[] }

const plain = (words: string) => words.replaceAll(/[\s*（）()]/g, '').toLowerCase()

/** a file of comma separated values, quoted as spreadsheets quote them */
export const tableOf = (text: string): readonly (readonly string[])[] => {
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  const said = text.replace(/^\uFEFF/, '')
  const close = () => {
    rows.at(-1)!.push(cell.trim())
    cell = ''
  }
  for (let at = 0; at < said.length; at += 1) {
    const letter = said[at]!
    if (quoted) {
      if (letter === '"' && said[at + 1] === '"') {
        cell += '"'
        at += 1
      } else if (letter === '"') quoted = false
      else cell += letter
    } else if (letter === '"') quoted = true
    else if (letter === ',') close()
    else if (letter === '\n') {
      close()
      rows.push([])
    } else if (letter !== '\r') cell += letter
  }
  close()
  return rows
}

/** the lines under the first row that names all of the columns that are asked for */
const linesIn = (
  rows: readonly { readonly line: number; readonly cells: readonly string[] }[],
  headings: readonly Headings[],
): ReadLines => {
  const columnOf = (words: string): Column | undefined =>
    COLUMNS.find((column) => headings.some((said) => plain(said[column]) === plain(words)))
  let missing: readonly Column[] = MUST
  for (const [at, { cells }] of rows.slice(0, 10).entries()) {
    const found = new Map<Column, number>()
    cells.forEach((words, index) => {
      const column = columnOf(words)
      if (column !== undefined && !found.has(column)) found.set(column, index)
    })
    const lacking = MUST.filter((column) => !found.has(column))
    if (lacking.length < missing.length) missing = lacking
    if (lacking.length > 0) continue
    const cellOf = (row: readonly string[], column: Column) => {
      const index = found.get(column)
      return index === undefined ? '' : (row[index] ?? '')
    }
    return {
      lines: rows.slice(at + 1).flatMap(({ line, cells: row }) => {
        const said = Object.fromEntries(
          COLUMNS.map((column) => [column, cellOf(row, column)]),
        ) as Record<Column, string>
        // a line that only says where nobody was entered is one still open
        return said.number === '' && said.name === '' ? [] : [{ line, cells: said }]
      }),
    }
  }
  return { missing }
}

const isCsv = (filename: string) => /\.csv$/i.test(filename)

export const readLines = async (
  bytes: Uint8Array,
  filename: string,
  headings: readonly Headings[],
): Promise<ReadLines> => {
  if (isCsv(filename)) {
    return linesIn(
      tableOf(new TextDecoder().decode(bytes)).map((cells, index) => ({ line: index + 1, cells })),
      headings,
    )
  }
  const book = await openWorkbook(bytes)
  let missing: ReadLines = { missing: MUST }
  for (const { name } of sheetsOf(book)) {
    const { headers, rows } = readTable(book, name, { headerRow: 1 })
    const letters = [
      ...new Set([
        ...headers.map(({ column }) => column),
        ...rows.flatMap((row) => Object.keys(row.cells)),
      ]),
    ].toSorted((one, other) => one.length - other.length || (one < other ? -1 : 1))
    const text = new Map(headers.map(({ column, text: words }) => [column, words]))
    const read = linesIn(
      [
        { line: 1, cells: letters.map((letter) => text.get(letter) ?? '') },
        ...rows.map(({ rowNo, cells }) => ({
          line: rowNo,
          cells: letters.map((letter) => cells[letter] ?? ''),
        })),
      ],
      headings,
    )
    if ('lines' in read) return read
    if (read.missing.length < missing.missing.length) missing = read
  }
  return missing
}

/** a list to be filled in: a line for each step at each unit, or none, with what may stand in two of its columns */
export const drawTemplate = async (spec: {
  readonly title: string
  readonly headings: Headings
  readonly choices: {
    readonly title: string
    readonly roles: readonly string[]
    readonly units: readonly string[]
  }
  readonly lines: readonly { readonly role: string; readonly unit: string }[]
}): Promise<Uint8Array> => {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet(spec.title, { views: [{ state: 'frozen', ySplit: 1 }] })
  const WIDE: Record<Column, number> = {
    number: 18,
    role: 22,
    unit: 32,
    name: 14,
    until: 20,
    note: 32,
  }
  sheet.columns = COLUMNS.map((column) => ({ key: column, width: WIDE[column] }))
  const head = sheet.addRow(
    COLUMNS.map((column) => `${spec.headings[column]}${MUST.includes(column) ? ' *' : ''}`),
  )
  head.font = { bold: true }
  for (const { role, unit } of spec.lines) sheet.addRow(['', role, unit, '', '', ''])
  // everything is text: a number keeps its zeros, and a date is what was typed
  sheet.eachRow((row) => row.eachCell({ includeEmpty: true }, (cell) => (cell.numFmt = '@')))
  const lists = book.addWorksheet(spec.choices.title)
  lists.columns = [{ width: 28 }, { width: 44 }]
  lists.addRow([spec.headings.role, spec.headings.unit]).font = { bold: true }
  const longest = Math.max(spec.choices.roles.length, spec.choices.units.length)
  for (let at = 0; at < longest; at += 1) {
    lists.addRow([spec.choices.roles[at] ?? '', spec.choices.units[at] ?? ''])
  }
  const last = Math.max(spec.lines.length + 1, 500)
  const offer = (letter: string, from: string, many: number) => {
    if (many === 0) return
    for (let line = 2; line <= last; line += 1) {
      sheet.getCell(`${letter}${String(line)}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'${spec.choices.title}'!$${from}$2:$${from}$${String(many + 1)}`],
      }
    }
  }
  offer('B', 'A', spec.choices.roles.length)
  offer('C', 'B', spec.choices.units.length)
  return new Uint8Array(await book.xlsx.writeBuffer())
}
