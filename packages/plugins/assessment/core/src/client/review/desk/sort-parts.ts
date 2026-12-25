import type { RoundSort } from '../../../review/round-sorts.ts'
import { SORT_TONE, type SortTone } from './sorts.ts'

/** what was dealt with today stands before all that waits, and is no sort of it */
export interface SortPart {
  readonly key: 'today' | RoundSort
  readonly tone: SortTone | 'settled'
  readonly many: number
}

export const sortParts = (
  /** how many were judged today; none where the list is narrowed, as today's are not of it */
  today: number,
  counted: readonly { readonly sort: RoundSort; readonly many: number }[],
): readonly SortPart[] => [
  ...(today === 0 ? [] : [{ key: 'today', tone: 'settled', many: today } as const]),
  ...counted.map(({ sort, many }) => ({ key: sort, tone: SORT_TONE[sort], many })),
]
