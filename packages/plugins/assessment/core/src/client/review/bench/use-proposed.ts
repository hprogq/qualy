import { useList } from '@qualy/web-i18n'
import { proposedBy } from './hint-words.ts'
import type { Hints } from './hints.ts'
import type { BenchRow } from './rows.ts'
import type { Passing } from './use-passing.ts'

/** a value the material would have a field say */
export interface Proposed {
  readonly id: string
  readonly name: string
  readonly says: string
  /** what it was worked out by */
  readonly from: string
  readonly take: () => void
}

/** the values the material would have a row say, for as long as it says others */
export const useProposed = (
  row: BenchRow,
  { determination }: Passing,
  hints: Hints | null,
): readonly Proposed[] => {
  const listed = useList()
  if (hints === null || determination.locked) return []
  return row.determined.flatMap(({ id, name }) => {
    const value = hints.proposed(id)
    if (value === undefined) return []
    const says = determination.say(id, value.value)
    if (says === determination.saysNow(id)) return []
    return [
      {
        id,
        name,
        says,
        from: proposedBy(value, listed),
        take: () => determination.take(id, value.value),
      },
    ]
  })
}
