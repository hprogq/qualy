import type { OfficePlace, OfficeTab } from './reads.ts'
import type { Office } from './use-office.ts'
import * as m from '#messages'

/** what the sheet is of */
export const sheetTitle = ({ place, item }: Pick<Office, 'place' | 'item'>): string =>
  place.view === 'acts'
    ? m.office_acts()
    : (item?.title ?? (place.itemId === null ? m.office_all() : m.queue_question()))

/** what the field over a list asks for: what is looked through is what the list is of */
export const seekWord = ({ view, tab }: Pick<OfficePlace, 'view' | 'tab'>, number: string) =>
  (view === 'acts'
    ? m.office_seekActs
    : tab === 'open'
      ? m.office_seekOpen
      : tab === 'revoked'
        ? m.office_seekRevoked
        : m.office_seek)({ number })

/** what a question is read as, with how many there are of what is not in the first */
export const tabsOf = ({ place, counts, item }: Pick<Office, 'place' | 'counts' | 'item'>) => {
  const { open, revoked } = counts.data ?? { open: null, revoked: 0 }
  const tab = (value: OfficeTab, name: string, count: number | null = null) => ({
    value,
    name,
    ...(count === null || count === 0 ? {} : { count }),
  })
  return [
    tab('records', m.office_list()),
    // nobody waits for anything on a question that was withdrawn, nor on all of them at once
    ...(place.itemId === null || item?.status === 'voided'
      ? []
      : [tab('open', m.office_open(), open)]),
    tab('revoked', m.office_revoked(), revoked),
  ]
}
