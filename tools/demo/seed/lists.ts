import ExcelJS from 'exceljs'
import type { ItemSpec } from '../rules.ts'
import type { Student } from './world.ts'

// Filling in the template an office takes for a question, the way somebody
// with a list would: whose row it is, each answer in its column, and why.

export interface ListRow {
  readonly student: Student
  readonly values: Readonly<Record<string, string | number>>
}

interface Placement {
  readonly column: string
  readonly kind: 'evidence' | 'recognition'
  readonly key: string
}

/** the bytes of the template with these rows in it */
export const filledTemplate = async (
  template: Uint8Array,
  spec: ItemSpec,
  rows: readonly ListRow[],
  basis: string,
): Promise<Buffer> => {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(template as unknown as ArrayBuffer)
  const sheet = book.getWorksheet('行政认定')!
  const { columns } = JSON.parse(String(book.getWorksheet('_qualy')!.getCell('A1').value)) as {
    columns: readonly Placement[]
  }
  // an answer the office determines stands in the determination's column, in
  // the order the question declares them; any other stands in its own
  const own = new Map(
    columns.flatMap(({ kind, key, column }) => (kind === 'evidence' ? [[key, column]] : [])),
  )
  const determined = columns.flatMap(({ kind, column }) => (kind === 'recognition' ? [column] : []))
  const { scoring } = spec
  const filledFrom =
    scoring.kind === 'formula'
      ? Object.values(scoring.recognitions).map(({ fromField }) => fromField)
      : scoring.kind === 'table'
        ? scoring.axes.map(({ key }) => key)
        : []
  for (const fromField of filledFrom) {
    if (fromField !== undefined && own.has(fromField)) continue
    const column = determined.shift()
    if (fromField !== undefined && column !== undefined) own.set(fromField, column)
  }
  const last = sheet.getRow(1).cellCount
  for (const { student, values } of rows) {
    const row = sheet.addRow([student.number, student.name])
    for (const field of spec.fields) {
      const value = values[field.key]
      const column = own.get(field.key)
      if (value === undefined || column === undefined) continue
      row.getCell(column).value =
        field.type === 'choice'
          ? (field.options.find((option) => option.value === value)?.label ?? String(value))
          : value
    }
    row.getCell(last).value = basis
  }
  return Buffer.from(await book.xlsx.writeBuffer())
}
