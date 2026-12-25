import { recordedOnly, trimAmount, type ItemDto } from './model.ts'
import { eachWorth } from './standing.ts'
import * as m from '#messages'

/** the one line that says how a question scores, in the reader's language */
export const calcLineOf = (item: ItemDto): string => {
  const each = eachWorth(item)
  if (item.itemType === 'constant') {
    return each === undefined ? m.entry_granted() : m.paper_grantedEach({ value: trimAmount(each) })
  }
  if (recordedOnly(item)) return m.entries_calcRecorded()
  return each === undefined
    ? m.entries_calcByRule()
    : m.myEntries_headEach({ value: trimAmount(each) })
}
