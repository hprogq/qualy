import type { InputSchema } from '@qualy/value-schema'
import { isAmount } from './amount.ts'

// The table a question is scored by: one condition or two, each with its own
// options, and an amount for every combination of them.
//
// "National first prize 8, provincial first prize 5" is how most rules are
// written, so it is what an administrator fills in - the table of the rules,
// cell by cell, with nothing to program. The conditions are the table's own:
// each is a fact somebody states and a reviewer determines, by way of the
// same contract a formula's parameters go through.
//
// Pure, and read on both sides: the form reads what is still missing off the
// same rules the server refuses a save by.

/** one thing a condition may be */
export interface TableOption {
  /** what answers carry; it stays when the words are changed */
  readonly value: string
  readonly label: string
}

/** one condition the amount depends on */
export interface TableAxis {
  /** the parameter it is determined as; it stays when the title is changed */
  readonly key: string
  readonly title: string
  readonly options: readonly TableOption[]
}

export interface ScoreTable {
  /** what the rows are told apart by, then what the columns are, where there are any */
  readonly axes: readonly TableAxis[]
  /** a row for every option of the first; in it an amount for every option of the second, or one */
  readonly amounts: readonly (readonly string[])[]
}

export { LOOKUP_REF } from './refs.ts'

export const TABLE_AXES_MOST = 2
export const TABLE_ROWS_MOST = 40
export const TABLE_COLUMNS_MOST = 20
/** how long the name of a condition or of an option may be */
export const TABLE_WORDS_MOST = 100

/** how many options one condition may have: the first runs down, the second across */
export const optionsMost = (axis: number): number =>
  axis === 0 ? TABLE_ROWS_MOST : TABLE_COLUMNS_MOST

/**
 * One thing that keeps a table from being used, and where it is.
 *
 * The first group is what a person filling one in still has to do or has to
 * put right; `shape` is a table no hand could have left behind.
 */
export type TableIssue =
  | { readonly code: 'axis-unnamed'; readonly axis: number }
  | { readonly code: 'axis-repeated'; readonly axis: number }
  | { readonly code: 'options-missing'; readonly axis: number }
  | { readonly code: 'options-too-many'; readonly axis: number }
  | { readonly code: 'option-unnamed'; readonly axis: number; readonly option: number }
  | { readonly code: 'option-repeated'; readonly axis: number; readonly option: number }
  | { readonly code: 'words-too-long'; readonly axis: number; readonly option?: number }
  | { readonly code: 'amount-missing'; readonly row: number; readonly column: number }
  | { readonly code: 'amount-invalid'; readonly row: number; readonly column: number }
  | { readonly code: 'shape' }

const KEY = /^[a-zA-Z][a-zA-Z0-9]{0,62}$/
const VALUE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const distinct = (words: readonly string[]): boolean => new Set(words).size === words.length

/** whether the table is one at all: its keys usable, its rows and columns all there */
const shaped = ({ axes, amounts }: ScoreTable): boolean =>
  axes.length > 0 &&
  axes.length <= TABLE_AXES_MOST &&
  axes.every((axis) => KEY.test(axis.key)) &&
  distinct(axes.map((axis) => axis.key)) &&
  axes.every(
    (axis) =>
      axis.options.every((option) => option.value.length <= 63 && VALUE.test(option.value)) &&
      distinct(axis.options.map((option) => option.value)),
  ) &&
  amounts.length === axes[0]!.options.length &&
  amounts.every((row) => row.length === (axes[1]?.options.length ?? 1))

/** everything that stands between a table and being used, in the order it is read */
export const tableIssues = (table: ScoreTable): readonly TableIssue[] => {
  if (!shaped(table)) return [{ code: 'shape' }]
  const { axes, amounts } = table
  const found: TableIssue[] = []
  for (const [axis, { title, options }] of axes.entries()) {
    const name = title.trim()
    if (name === '') found.push({ code: 'axis-unnamed', axis })
    else if (name.length > TABLE_WORDS_MOST) found.push({ code: 'words-too-long', axis })
    else if (axes.slice(0, axis).some((one) => one.title.trim() === name)) {
      found.push({ code: 'axis-repeated', axis })
    }
    if (options.length === 0) found.push({ code: 'options-missing', axis })
    if (options.length > optionsMost(axis)) found.push({ code: 'options-too-many', axis })
    for (const [option, { label }] of options.entries()) {
      const words = label.trim()
      if (words === '') found.push({ code: 'option-unnamed', axis, option })
      else if (words.length > TABLE_WORDS_MOST) found.push({ code: 'words-too-long', axis, option })
      else if (options.slice(0, option).some((one) => one.label.trim() === words)) {
        found.push({ code: 'option-repeated', axis, option })
      }
    }
  }
  for (const [row, cells] of amounts.entries()) {
    for (const [column, cell] of cells.entries()) {
      const amount = cell.trim()
      if (isAmount(amount)) continue
      // "-" and "12." are amounts somebody is in the middle of
      const begun =
        /^-?\.?$/.test(amount) || (/^-?\d+\.$/.test(amount) && isAmount(amount.slice(0, -1)))
      found.push({ code: begun ? 'amount-missing' : 'amount-invalid', row, column })
    }
  }
  return found
}

/**
 * What a table needs to be told about a record: which option of each
 * condition it is.
 *
 * Asked of tables still being filled in as well, so words that are not there
 * yet are simply left out.
 */
export const tableInputSchema = ({ axes }: Pick<ScoreTable, 'axes'>): InputSchema => ({
  type: 'object',
  properties: Object.fromEntries(
    axes.map(({ key, title, options }) => [
      key,
      {
        type: 'string' as const,
        ...(title.trim() === '' ? {} : { title: title.trim() }),
        enum: options.map((option) => option.value),
        'x-qualy-enumLabels': Object.fromEntries(
          options.map((option) => [option.value, option.label.trim()]),
        ),
      },
    ]),
  ),
  required: axes.map((axis) => axis.key),
  additionalProperties: false,
  'x-qualy-order': axes.map((axis) => axis.key),
})

/** a stored configuration as the table it is, or null when it is not one */
export const tableOf = (config: unknown): ScoreTable | null => {
  const { axes, amounts } = (config ?? {}) as { axes?: unknown; amounts?: unknown }
  if (!Array.isArray(axes) || !Array.isArray(amounts)) return null
  const words = (value: unknown): value is string => typeof value === 'string'
  const read = axes.every((axis: unknown) => {
    const { key, title, options } = (axis ?? {}) as Record<string, unknown>
    return (
      words(key) &&
      words(title) &&
      Array.isArray(options) &&
      options.every((option: unknown) => {
        const { value, label } = (option ?? {}) as Record<string, unknown>
        return words(value) && words(label)
      })
    )
  })
  if (!read || !amounts.every((row: unknown) => Array.isArray(row) && row.every(words))) return null
  const table: ScoreTable = { axes, amounts }
  return shaped(table) ? table : null
}
