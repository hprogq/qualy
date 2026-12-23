import { compareDecimal, parseDecimal } from '@qualy/value-schema'

import { isAmount } from './amount.ts'
import { LOOKUP_REF, tableOf } from './score-table.ts'

// What one record of a question comes to, as far as that can be read off the
// way it is scored: a fixed amount is one figure, a table is everything
// between its lowest cell and its highest. A formula says nothing until it is
// run, and neither does a table with a cell still to be filled in.
//
// Pure, and read on both sides, wherever a question is told by its worth.

/** the least and the most one record comes to, the same words twice where they are one amount */
export interface Worth {
  readonly least: string
  readonly most: string
}

const figure = (value: unknown): string | null => {
  const words = typeof value === 'string' ? value.trim() : ''
  return isAmount(words) ? words : null
}

/** what one record is worth, or null where nothing on the page can tell */
export const worthOf = (
  calculator: { readonly ref?: string; readonly config?: unknown } | null | undefined,
): Worth | null => {
  const config = calculator?.config
  if (calculator?.ref !== LOOKUP_REF) {
    const value = figure((config as { value?: unknown } | null | undefined)?.value)
    return value === null ? null : { least: value, most: value }
  }
  const amounts = tableOf(config)?.amounts.flat().map(figure) ?? []
  if (amounts.length === 0 || !amounts.every((one) => one !== null)) return null
  const apart = (a: string, b: string) => compareDecimal(parseDecimal(a)!, parseDecimal(b)!)
  const ordered = amounts.toSorted(apart)
  const [least, most] = [ordered[0]!, ordered.at(-1)!]
  // 3 and 3.00 are one amount, and said as one
  return apart(least, most) === 0 ? { least: most, most } : { least, most }
}
