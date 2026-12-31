import { useMemo } from 'react'
import type { NamespacedId } from '@qualy/ui-contract'
import { usePageQueryState } from '@qualy/web-runtime'
import { CAME_FROM, type CameFrom } from './reads.ts'
import * as m from '#messages'

const LED_FROM: Readonly<
  Record<CameFrom, { readonly page: NamespacedId; readonly word: () => string }>
> = {
  roster: { page: 'assessment/batch-results', word: () => m.records_backToRoster() },
  statistics: { page: 'assessment/batch-statistics', word: () => m.records_backToStatistics() },
  items: { page: 'assessment/batch-items', word: () => m.records_backToItems() },
}

export interface CameFromPage {
  readonly page: NamespacedId
  /** what it was narrowed to and where they were in it, which came along in the address */
  readonly search: Readonly<Record<string, string>>
  /** what the way back there is called */
  readonly word: string
}

/** the page somebody came to the claims from, as they left it; null where it was none of those */
export const useCameFrom = (): CameFromPage | null => {
  const [from] = usePageQueryState('from')
  const [left] = usePageQueryState('back')
  return useMemo(() => {
    const came = CAME_FROM.find((one) => one === from)
    if (came === undefined) return null
    const { page, word } = LED_FROM[came]
    return { page, search: Object.fromEntries(new URLSearchParams(left)), word: word() }
  }, [from, left])
}
