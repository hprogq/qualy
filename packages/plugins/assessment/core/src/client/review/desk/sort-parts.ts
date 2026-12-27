import type { RoundSort } from '../../../review/round-sorts.ts'
import type { Part } from '@qualy/web-table/part-bar'
import { SORT_TONE, SORT_WORD } from './sorts.ts'
import * as m from '#messages'

/** the day's work: what was dealt with today, which is no sort of what waits, and then each sort of that */
export const sortParts = (
  /** how many were judged today; none where the list is narrowed, as today's are not of it */
  today: number,
  counted: readonly { readonly sort: RoundSort; readonly many: number }[],
  /** opens what was done today */
  onToday: () => void,
): readonly Part[] => [
  ...(today === 0
    ? []
    : [
        {
          key: 'today',
          name: m.queue_today(),
          tone: 'settled',
          many: today,
          onGo: onToday,
        } as const,
      ]),
  ...counted.map(({ sort, many }) => ({
    key: sort,
    name: SORT_WORD[sort](),
    tone: SORT_TONE[sort],
    many,
  })),
]
