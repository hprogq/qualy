import { usePageQueryUpdate } from '@qualy/web-runtime'
import { EVERYTHING, type OfficeTab } from './reads.ts'

/** leaves behind whatever the list was narrowed to: it was of other columns */
const elsewhere = {
  ...{ view: '', item: '', tab: '', act: '', did: '', record: '' },
  ...{ q: '', f: '', sort: '', unit: '', page: '', cols: '' },
} as const

type How = 'push' | 'replace'

/** the ways of moving about what the office recorded */
export const useOfficeGo = () => {
  const update = usePageQueryUpdate()
  return {
    /** one question's records, or those on all of them */
    toRecords: (
      itemId: string | null,
      tab: OfficeTab = 'records',
      more: Record<string, string> = {},
      history: How = 'replace',
    ) =>
      update(
        { ...elsewhere, item: itemId ?? EVERYTHING, tab: tab === 'records' ? '' : tab, ...more },
        { history },
      ),
    toActs: (more: Record<string, string> = {}, history: How = 'replace') =>
      update({ ...elsewhere, view: 'acts', ...more }, { history }),
    /** the contents, where a list stands in place of them */
    toContents: () => update(elsewhere, { history: 'replace' }),
    /** the same question read another way, narrowed to the same people */
    toTab: (tab: OfficeTab) => update({ tab: tab === 'records' ? '' : tab, page: '' }),
    /** an act told in full, or in one line again */
    turnAct: (actId: string | null) => update({ did: actId ?? '' }, { history: 'replace' }),
    clear: () => update({ q: '', f: '', unit: '', act: '', page: '' }),
    update,
  }
}

export type OfficeGo = ReturnType<typeof useOfficeGo>
