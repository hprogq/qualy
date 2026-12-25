import type { SupportedLocale } from '@qualy/i18n-contract'
import { recognitionRows } from '../entry/recognition-values.ts'
import type { RoundActDto } from './use-round-claims.ts'
import * as m from '#messages'

/** what an act determined otherwise than it had stood, a phrase to each */
export const changeWords = (
  change: NonNullable<RoundActDto['change']>,
  locale: SupportedLocale,
): readonly string[] => {
  const { fields, was, is, turned } = change
  const before = new Map(
    recognitionRows({ fields, values: was }, locale).map((row) => [row.id, row.text]),
  )
  const moved = recognitionRows({ fields, values: is }, locale).flatMap((row) =>
    before.get(row.id) === row.text
      ? []
      : [
          m.records_moved({
            field: row.label,
            was: before.get(row.id) || m.claims_blank(),
            now: row.text,
          }),
        ],
  )
  return turned === null
    ? moved
    : [(turned === 'passed' ? m.records_turnedPassed : m.records_turnedRefused)(), ...moved]
}
