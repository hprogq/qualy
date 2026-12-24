import * as m from '#messages'
import { useDayHeading } from '../model.ts'
import type { QueuePage } from '../queue.ts'
import type { IndexEntry } from './QueueIndex.tsx'
import type { Grouping } from './grouping.ts'

/** groups to a page of the index */
export const INDEX_PAGE = 20

export function useQueueIndex(grouping: Grouping, data: QueuePage) {
  const heading = useDayHeading()
  const person = grouping === 'person'
  const byDay = grouping === 'time'
  const nameOf = (group: QueuePage['groups'][number]) =>
    byDay ? heading(group.oldest) : group.name
  const noteOf = (group: QueuePage['groups'][number]) =>
    person
      ? [group.businessNo, group.unitName].filter((part) => part !== null).join('\u3000') || null
      : null
  const entriesOf = (groups: QueuePage['groups']): readonly IndexEntry[] =>
    groups.map((group) => ({
      key: group.key,
      name: nameOf(group),
      note: noteOf(group),
      count: group.count,
    }))
  const all: IndexEntry = {
    key: '',
    name: byDay ? m.review_allDays() : person ? m.review_allPeople() : m.review_filterAllItems(),
    note: null,
    count: data.filteredTotal,
  }
  return { all, entries: entriesOf(data.groups), entriesOf, nameOf, noteOf }
}
