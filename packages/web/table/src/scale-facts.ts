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
    column.field === true && blank > 0 ? [{ name: m.blank(), says: words.count(blank) }] : []
  if (column.kind !== 'number') return [fact(m.middle(), scale.middle), ...unsaid]
  return [
    { name: m.mean(), says: words.measure(scale.mean, column) },
    { name: m.middle(), says: words.measure(scale.middle, column) },
    ...(scale.deviation === null
      ? []
      : [{ name: m.deviation(), says: words.measure(scale.deviation, column) }]),
    { name: m.quarter(), says: words.measure(scale.quarter, column) },
    fact(m.least(), scale.least),
    { name: m.threeQuarters(), says: words.measure(scale.threeQuarters, column) },
    fact(m.most(), scale.most),
    ...unsaid,
  ]
}
