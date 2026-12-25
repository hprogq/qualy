import { usePageQueryUpdate } from '@qualy/web-runtime'
import type { StaffKey, StaffPlace, StaffTab } from './reads.ts'

type Change = Partial<Record<StaffKey, string>>

/** what narrows a list, whichever list that is */
const NARROWED: Change = {
  q: '',
  no: '',
  state: '',
  role: '',
  can: '',
  lasting: '',
  made: '',
  kind: '',
  page: '',
}
const HERE = { history: 'replace' } as const

/** the ways of moving about the staff of a round */
export const useStaffGo = () => {
  const update = usePageQueryUpdate()
  return {
    /** narrowed otherwise, from the first page on */
    narrow: (next: Change) => update({ page: '', ...next }, HERE),
    toPage: (page: number) => update({ page: page === 1 ? '' : String(page) }),
    /** the staff of one unit, or everybody; what else they are looked for by stays */
    toUnit: (unitId: string | null, tab: StaffTab) =>
      update(
        { unit: unitId ?? '', page: '', ...(tab === 'acts' ? { ...NARROWED, tab: '' } : {}) },
        HERE,
      ),
    /** another list, narrowed by nothing but the unit that is open */
    toTab: (tab: StaffTab) => update({ ...NARROWED, tab: tab === 'people' ? '' : tab }, HERE),
    /** a list as something else on the page names it */
    toList: (tab: StaffTab, narrowed: Change) =>
      update({ ...NARROWED, tab: tab === 'people' ? '' : tab, ...narrowed }, HERE),
    /** the record of everything that was done, over all of the round */
    toActs: () => update({ ...NARROWED, tab: 'acts', unit: '' }, HERE),
    clear: () => update(NARROWED, HERE),
    update,
  }
}
export type StaffGo = ReturnType<typeof useStaffGo>

/** one of several values chosen, or no longer, as the address keeps them */
export const turnedOne = (all: readonly string[], one: string): string =>
  (all.includes(one) ? all.filter((other) => other !== one) : [...all, one]).join(',')

/** nothing narrows the open list but the unit and what it opens on */
export const isPlain = (place: StaffPlace): boolean =>
  place.search.trim() === '' &&
  place.numbers.length === 0 &&
  place.state === null &&
  place.roleIds.length === 0 &&
  place.codes.length === 0 &&
  place.lasting === null &&
  place.kind === null &&
  place.temporary === null &&
  place.standing === null &&
  place.group === null
