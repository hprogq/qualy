import type { Column, Facts } from './column.ts'
import type { ColumnWords } from './use-column-words.ts'
import * as m from '#messages'

/** one of the figures a scale is summed up in */
export interface ScaleFact {
  readonly name: string
  readonly says: string
}

/**
 * What lies on a scale, in figures. A measure has all of them; days have a
 * middle but no mean anybody would ask for, and a moment is told by its ends,
 * which stand under the drawing already.
 */
export const scaleFacts = (
  column: Column,
  { scale, blank }: Facts,
  words: ColumnWords,
): readonly ScaleFact[] => {
  if (scale === null || column.kind === 'moment') return []
  const fact = (name: string, at: number): ScaleFact => ({ name, says: words.amount(column, at) })
  const unsaid: readonly ScaleFact[] =
    column.field === true && blank > 0 ? [{ name: m.table_blank(), says: words.count(blank) }] : []
  if (column.kind !== 'number') return [fact(m.table_middle(), scale.middle), ...unsaid]
  return [
    { name: m.table_mean(), says: words.measure(scale.mean, column) },
    { name: m.table_middle(), says: words.measure(scale.middle, column) },
    ...(scale.deviation === null
      ? []
      : [{ name: m.table_deviation(), says: words.measure(scale.deviation, column) }]),
    { name: m.table_quarter(), says: words.measure(scale.quarter, column) },
    fact(m.table_least(), scale.least),
    { name: m.table_threeQuarters(), says: words.measure(scale.threeQuarters, column) },
    fact(m.table_most(), scale.most),
    ...unsaid,
  ]
}
