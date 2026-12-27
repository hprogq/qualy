import type { Block } from '@qualy/ui/table-text'
import { canonicalJson, newKey, type DraftExample } from '../draft/content.ts'
import { EXPECTED, NAME, amountIn, cellValue, type InputColumn } from './columns.ts'

// What can be done to a set of examples in the table they are written in.

type Examples = readonly DraftExample[]
type Input = DraftExample['input']

const put = (examples: Examples, key: string, change: (one: DraftExample) => DraftExample) =>
  examples.map((one) => (one.key === key ? change(one) : one))

const withInput = (input: Input, column: string, value: unknown): Input => {
  const { [column]: _was, ...rest } = input
  return value === undefined ? rest : { ...input, [column]: value }
}

/** one example with something else in one of its cells */
export const writtenIn = (
  example: DraftExample,
  column: InputColumn | typeof NAME | typeof EXPECTED,
  text: string,
  locale: string,
  byHand = true,
): DraftExample =>
  column === NAME
    ? { ...example, name: text }
    : column === EXPECTED
      ? { ...example, expected: amountIn(text) }
      : {
          ...example,
          input: withInput(
            example.input,
            column.key,
            cellValue(column.schema, text, locale, byHand),
          ),
        }

export const changed = (
  examples: Examples,
  key: string,
  change: Partial<Omit<DraftExample, 'key'>>,
): Examples => put(examples, key, (one) => ({ ...one, ...change }))

/**
 * What a new example begins with: where every example there is says the same of
 * a parameter - a rate, a limit - the next one mostly does too. One example
 * alone says nothing about what they have in common.
 */
const inCommon = (examples: Examples): Input => {
  const [first, ...rest] = examples
  if (first === undefined || rest.length === 0) return {}
  return Object.fromEntries(
    Object.entries(first.input).filter(([name, value]) =>
      rest.every(({ input }) => canonicalJson(input[name]) === canonicalJson(value)),
    ),
  )
}

export const added = (examples: Examples): readonly [Examples, key: string] => {
  const key = newKey()
  return [[...examples, { key, name: '', input: inCommon(examples), expected: '' }], key]
}

/** the same again right under it */
export const copied = (
  examples: Examples,
  key: string,
  nameOf: (name: string) => string,
): readonly [Examples, key: string] => {
  const at = examples.findIndex((one) => one.key === key)
  const of = examples[at]
  if (of === undefined) return [examples, key]
  const copy = { ...of, key: newKey(), name: of.name.trim() === '' ? '' : nameOf(of.name) }
  return [[...examples.slice(0, at + 1), copy, ...examples.slice(at + 1)], copy.key]
}

export const removed = (examples: Examples, key: string): Examples =>
  examples.filter((one) => one.key !== key)

/**
 * Cells from somewhere else, laid over the table from one of its cells on: to
 * the right as far as it has columns, and down as far as there may be
 * examples, which are added where there are none.
 */
export const pasted = (
  examples: Examples,
  {
    block,
    rows,
    from,
    columns,
    most,
    locale,
  }: {
    readonly block: Block
    /** the examples in the order they stand in the table */
    readonly rows: readonly string[]
    readonly from: { readonly row: string; readonly column: string }
    readonly columns: readonly (InputColumn | typeof NAME | typeof EXPECTED)[]
    readonly most: number
    readonly locale: string
  },
): Examples => {
  const keyOf = (column: InputColumn | string) => (typeof column === 'string' ? column : column.key)
  const across = columns.findIndex((column) => keyOf(column) === from.column)
  const down = rows.indexOf(from.row)
  if (across < 0 || down < 0) return examples
  let next = examples
  block.forEach((cells, at) => {
    let key = rows[down + at]
    if (key === undefined) {
      if (next.length >= most) return
      ;[next, key] = added(next)
    }
    cells.forEach((text, beside) => {
      const column = columns[across + beside]
      if (column === undefined) return
      next = put(next, key, (one) => writtenIn(one, column, text.trim(), locale, false))
    })
  })
  return next
}
