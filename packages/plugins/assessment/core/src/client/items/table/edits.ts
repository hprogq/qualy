import type { ScoreTable, TableAxis, TableOption } from '../../../scoring/score-table.ts'
import type { Reading } from './paste.ts'

// Everything a hand does to a score table, each as a table made from a table.
//
// What stands on the page may hold rows and columns nobody has written in
// yet: they are paper to write on, and `tidy` is the table without them,
// which is the one that is kept. A condition and an option keep the name they
// are stored under through every one of these, since that name is what
// determinations already made go by; only something new is given a new one.

/** how much paper a table nobody has written in opens with */
const ROWS_AT_FIRST = 3
const COLUMNS_AT_FIRST = 3

const minted = (prefix: string, taken: ReadonlySet<string>): string => {
  for (;;) {
    const name = `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    if (!taken.has(name)) return name
  }
}

const keysOf = (table: ScoreTable): ReadonlySet<string> => new Set(table.axes.map((one) => one.key))

/** options nobody has named, under names of their own */
const blankOptions = (count: number, beside: readonly TableOption[] = []): TableOption[] => {
  const taken = new Set(beside.map((one) => one.value))
  return Array.from({ length: count }, () => {
    const value = minted('o', taken)
    taken.add(value)
    return { value, label: '' }
  })
}

const blankAxis = (options: number, taken: ReadonlySet<string> = new Set()): TableAxis => ({
  key: minted('f', taken),
  title: '',
  options: blankOptions(options),
})

/** the table a question starts with: one condition, not named, with nothing under it */
export const blankTable = (): ScoreTable => ({ axes: [blankAxis(0)], amounts: [] })

const columnsOf = (table: ScoreTable): number => table.axes[1]?.options.length ?? 1

const blankRow = (columns: number): string[] => Array.from({ length: columns }, () => '')

const written = (words: string | undefined): boolean => (words ?? '').trim() !== ''

const rowWritten = (table: ScoreTable, row: number): boolean =>
  written(table.axes[0]!.options[row]!.label) || table.amounts[row]!.some(written)

const columnWritten = (table: ScoreTable, column: number): boolean =>
  written(table.axes[1]?.options[column]?.label) ||
  table.amounts.some((row) => written(row[column]))

/** nothing on it at all: not a name, not an amount */
export const isBlank = (table: ScoreTable): boolean =>
  table.axes.every(
    (axis) => !written(axis.title) && axis.options.every((one) => !written(one.label)),
  ) && table.amounts.every((row) => !row.some(written))

/** the rows somebody has written in, by the place each has on the paper */
export const writtenRows = (table: ScoreTable): readonly number[] =>
  table.axes[0]!.options.map((_, row) => row).filter((row) => rowWritten(table, row))

/** the columns of amounts somebody has written in; a table of one condition has one, always */
export const writtenColumns = (table: ScoreTable): readonly number[] =>
  table.axes[1]?.options.map((_, column) => column).filter((at) => columnWritten(table, at)) ?? [0]

/** the table without the paper nobody wrote on: what is kept, judged and sent */
export const tidy = (table: ScoreTable): ScoreTable => {
  const [rows, columns] = table.axes
  const keptRows = writtenRows(table)
  const keptColumns = writtenColumns(table)
  if (
    keptRows.length === rows!.options.length &&
    (columns === undefined || keptColumns.length === columns.options.length)
  ) {
    return table
  }
  return {
    axes: [
      { ...rows!, options: keptRows.map((row) => rows!.options[row]!) },
      ...(columns === undefined
        ? []
        : [{ ...columns, options: keptColumns.map((column) => columns.options[column]!) }]),
    ],
    amounts: keptRows.map((row) => keptColumns.map((column) => table.amounts[row]![column]!)),
  }
}

/** a kept table laid out to be written on: never without a row or a column to write in */
export const laidOut = (table: ScoreTable): ScoreTable => {
  const [rows, columns] = table.axes
  const across =
    columns === undefined || columns.options.length > 0
      ? table
      : {
          axes: [rows!, { ...columns, options: blankOptions(COLUMNS_AT_FIRST) }],
          amounts: table.amounts.map(() => blankRow(COLUMNS_AT_FIRST)),
        }
  return rows!.options.length > 0
    ? across
    : {
        axes: [{ ...rows!, options: blankOptions(ROWS_AT_FIRST) }, ...across.axes.slice(1)],
        amounts: Array.from({ length: ROWS_AT_FIRST }, () => blankRow(columnsOf(across))),
      }
}

/** whether two tables say the same, whatever order their keys happen to be written in */
export const sameTable = (a: ScoreTable, b: ScoreTable): boolean =>
  a.axes.length === b.axes.length &&
  a.axes.every((axis, at) => {
    const other = b.axes[at]!
    return (
      axis.key === other.key &&
      axis.title === other.title &&
      axis.options.length === other.options.length &&
      axis.options.every(
        (one, option) =>
          one.value === other.options[option]!.value && one.label === other.options[option]!.label,
      )
    )
  }) &&
  a.amounts.length === b.amounts.length &&
  a.amounts.every(
    (row, at) =>
      row.length === b.amounts[at]!.length &&
      row.every((amount, column) => amount === b.amounts[at]![column]),
  )

// ---- words and amounts --------------------------------------------------

const withAxis = (table: ScoreTable, axis: number, next: Partial<TableAxis>): ScoreTable => ({
  ...table,
  axes: table.axes.map((one, at) => (at === axis ? { ...one, ...next } : one)),
})

export const titled = (table: ScoreTable, axis: number, title: string): ScoreTable =>
  withAxis(table, axis, { title })

export const labelled = (
  table: ScoreTable,
  axis: number,
  option: number,
  label: string,
): ScoreTable =>
  withAxis(table, axis, {
    options: table.axes[axis]!.options.map((one, at) => (at === option ? { ...one, label } : one)),
  })

export const priced = (
  table: ScoreTable,
  row: number,
  column: number,
  amount: string,
): ScoreTable => ({
  ...table,
  amounts: table.amounts.map((cells, at) =>
    at === row ? cells.map((cell, one) => (one === column ? amount : cell)) : cells,
  ),
})

// ---- rows and columns ---------------------------------------------------

const inserted = <T>(list: readonly T[], at: number, items: readonly T[]): T[] => [
  ...list.slice(0, at),
  ...items,
  ...list.slice(at),
]

/** so many more options of a condition, from a place on: a row each, or a column each */
export const withOptions = (table: ScoreTable, axis: number, at: number, count = 1): ScoreTable => {
  const { options } = table.axes[axis]!
  const next = withAxis(table, axis, {
    options: inserted(options, at, blankOptions(count, options)),
  })
  return axis === 0
    ? {
        ...next,
        amounts: inserted(
          table.amounts,
          at,
          Array.from({ length: count }, () => blankRow(columnsOf(table))),
        ),
      }
    : { ...next, amounts: table.amounts.map((row) => inserted(row, at, blankRow(count))) }
}

export const withoutOption = (table: ScoreTable, axis: number, at: number): ScoreTable => {
  const next = withAxis(table, axis, {
    options: table.axes[axis]!.options.filter((_, one) => one !== at),
  })
  return axis === 0
    ? { ...next, amounts: table.amounts.filter((_, row) => row !== at) }
    : { ...next, amounts: table.amounts.map((row) => row.filter((_, column) => column !== at)) }
}

const moved = <T>(list: readonly T[], from: number, to: number): T[] => {
  const rest = list.filter((_, at) => at !== from)
  return inserted(rest, to, [list[from]!])
}

export const withOptionMoved = (
  table: ScoreTable,
  axis: number,
  from: number,
  to: number,
): ScoreTable => {
  const next = withAxis(table, axis, { options: moved(table.axes[axis]!.options, from, to) })
  return axis === 0
    ? { ...next, amounts: moved(table.amounts, from, to) }
    : { ...next, amounts: table.amounts.map((row) => moved(row, from, to)) }
}

// ---- conditions ---------------------------------------------------------

/**
 * A second condition, read across. The amounts there are go on standing where
 * they stood, in the first of its columns.
 */
export const withCondition = (table: ScoreTable, columns = COLUMNS_AT_FIRST): ScoreTable => ({
  axes: [table.axes[0]!, blankAxis(columns, keysOf(table))],
  amounts: table.amounts.map((row) => [row[0]!, ...blankRow(columns - 1)]),
})

/** one condition fewer; the amounts kept are the first ones the other had */
export const withoutCondition = (table: ScoreTable, axis: number): ScoreTable => {
  const kept = table.axes[1 - axis]!
  return {
    axes: [kept],
    amounts:
      axis === 1
        ? table.amounts.map((row) => [row[0] ?? ''])
        : kept.options.map((_, column) => [table.amounts[0]?.[column] ?? '']),
  }
}

// ---- what is pasted -----------------------------------------------------

/** a place in the table: rows and columns from 0, and -1 for the names beside and above them */
export interface Place {
  readonly row: number
  readonly column: number
}

/**
 * Cells written from a place on, the way a sheet takes them: over what is
 * there, with as many rows and columns more as they need.
 */
export const filled = (
  table: ScoreTable,
  at: Place,
  cells: readonly (readonly string[])[],
  read: (amount: string) => string,
): ScoreTable => {
  const width = Math.max(...cells.map((row) => row.length))
  let next = table
  const columns = at.column + width
  if (next.axes[1] === undefined && columns > 1) next = withCondition(next, columns)
  const across = columnsOf(next)
  if (columns > across) next = withOptions(next, 1, across, columns - across)
  const down = next.axes[0]!.options.length
  const rows = at.row + cells.length
  if (rows > down) next = withOptions(next, 0, down, rows - down)
  const written = (axis: number, from: number, words: (option: number) => string | undefined) =>
    withAxis(next, axis, {
      options: next.axes[axis]!.options.map((one, option) => {
        const label = option < from ? undefined : words(option)
        return label === undefined ? one : { ...one, label: label.trim() }
      }),
    })
  if (at.column === -1) next = written(0, Math.max(at.row, 0), (row) => cells[row - at.row]?.[0])
  if (at.row === -1) {
    if (at.column === -1) next = titled(next, 0, cells[0]![0]!.trim())
    if (next.axes[1] !== undefined) {
      next = written(1, Math.max(at.column, 0), (column) => cells[0]![column - at.column])
    }
  }
  return {
    ...next,
    amounts: next.amounts.map((row, down) =>
      row.map((amount, column) => {
        const cell = cells[down - at.row]?.[column - at.column]
        return down < at.row || column < at.column || cell === undefined ? amount : read(cell)
      }),
    ),
  }
}

/** a condition as it was pasted, under the names it already goes by */
const readAxis = (
  was: TableAxis | undefined,
  { title, labels }: { title: string; labels: readonly string[] },
  taken: ReadonlySet<string>,
): TableAxis => {
  const left = new Map(was?.options.map((one) => [one.label.trim(), one.value]))
  const used = new Set(left.values())
  return {
    key: was?.key ?? minted('f', taken),
    title: title === '' ? (was?.title ?? '') : title,
    options: labels.map((label) => {
      // an option that was there under these words is still that option
      const known = left.get(label)
      left.delete(label)
      if (known !== undefined) return { value: known, label }
      const value = minted('o', used)
      used.add(value)
      return { value, label }
    }),
  }
}

/** a whole table pasted: it stands instead of what was there */
export const replacedBy = (table: ScoreTable, reading: Reading): ScoreTable => {
  const rows = readAxis(table.axes[0], reading.axes[0]!, new Set())
  const across = reading.axes[1]
  return {
    axes: [
      rows,
      ...(across === undefined ? [] : [readAxis(table.axes[1], across, new Set([rows.key]))]),
    ],
    amounts: reading.amounts,
  }
}
