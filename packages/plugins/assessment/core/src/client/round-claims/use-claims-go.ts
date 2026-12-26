import { usePageQueryUpdate } from '@qualy/web-runtime'
import { type ClaimTab, EVERYTHING } from './reads.ts'

/**
 * Leaves behind whatever the list was narrowed to: it was of other columns.
 * The people somebody chose stay, because it is them the reader is after,
 * whichever question they turn to (§32.122); so does the way back.
 */
const elsewhere = {
  ...{ view: '', item: '', tab: '', claim: '' },
  ...{ q: '', f: '', sort: '', unit: '', page: '', cols: '' },
  ...{ basis: '', check: '', by: '', on: '', groups: '', when: '' },
} as const

/** the ways of moving about the claims of a round */
export const useClaimsGo = () => {
  const update = usePageQueryUpdate()
  return {
    /** one question's claims, or everybody's on all of them */
    toClaims: (
      itemId: string | null,
      tab: ClaimTab = 'records',
      more: Record<string, string> = {},
      history: 'push' | 'replace' = 'replace',
    ) =>
      update(
        { ...elsewhere, item: itemId ?? EVERYTHING, tab: tab === 'records' ? '' : tab, ...more },
        { history },
      ),
    toActs: (more: Record<string, string> = {}, history: 'push' | 'replace' = 'replace') =>
      update({ ...elsewhere, view: 'acts', ...more }, { history }),
    /** the contents, where a list stands in place of them */
    toContents: () => update({ ...elsewhere, who: '' }, { history: 'replace' }),
    /** the same question read another way, narrowed as it was */
    toTab: (tab: ClaimTab) => update({ tab: tab === 'records' ? '' : tab, page: '' }),
    update,
  }
}

export type ClaimsGo = ReturnType<typeof useClaimsGo>
