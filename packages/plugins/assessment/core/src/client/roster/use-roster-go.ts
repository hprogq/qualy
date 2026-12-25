import { usePageQueryUpdate } from '@qualy/web-runtime'
import type { RosterTab } from './reads.ts'

/** what finds people, beside the unit they stand in */
const sought = { q: '', f: '', no: '', page: '' } as const

/** the ways of moving about the people of a round */
export const useRosterGo = () => {
  const update = usePageQueryUpdate()
  return {
    /** the people of one unit, or everybody; what else they are looked for by stays */
    toUnit: (unitId: string | null, tab: RosterTab) =>
      update(
        { unit: unitId ?? '', tab: tab === 'people' || tab === 'changes' ? '' : tab, page: '' },
        { history: 'replace' },
      ),
    toTab: (tab: RosterTab) =>
      update({ tab: tab === 'people' ? '' : tab, kind: '', page: '' }, { history: 'replace' }),
    /** the record of what was done to the roster, over all of it */
    toChanges: () =>
      update({ ...sought, tab: 'changes', unit: '', kind: '', sort: '' }, { history: 'replace' }),
    /** only the people with these numbers */
    toNumbers: (numbers: readonly string[]) =>
      update({ ...sought, no: numbers.join(','), tab: '', kind: '' }, { history: 'replace' }),
    clear: () => update({ ...sought }, { history: 'replace' }),
    update,
  }
}

export type RosterGo = ReturnType<typeof useRosterGo>
