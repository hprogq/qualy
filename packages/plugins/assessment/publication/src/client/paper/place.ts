import { useCallback, useMemo, useState } from 'react'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'

// What of a publication its reader is looking at: which of their units, the
// list or their own result, and what of the list. A page keeps it in its
// address; a preview, which is about somebody else, keeps it to itself.

export interface PaperPlace {
  readonly level: string
  readonly tab: 'list' | 'parts'
  readonly order: string
  readonly unit: string
  readonly q: string
  readonly page: number
  /** the claim that is open */
  readonly claim: string
}

export interface PaperAt extends PaperPlace {
  readonly go: (to: Partial<PaperPlace>) => void
}

const START: PaperPlace = {
  level: '',
  tab: 'list',
  order: '',
  unit: '',
  q: '',
  page: 1,
  claim: '',
}

/** turning to another unit or looking for somebody begins the list again */
const from = (to: Partial<PaperPlace>): Partial<PaperPlace> => ({
  ...(['level', 'order', 'unit', 'q'].some((key) => key in to) ? { page: 1 } : {}),
  ...('level' in to ? { unit: '' } : {}),
  ...to,
})

export function useOwnPlace(): PaperAt {
  const [place, setPlace] = useState(START)
  const go = useCallback(
    (to: Partial<PaperPlace>) => setPlace((was) => ({ ...was, ...from(to) })),
    [],
  )
  return useMemo(() => ({ ...place, go }), [place, go])
}

/** the place as the page's address has it, and the way to another publication */
export function useAddressedPlace(): PaperAt & {
  readonly turnTo: (publication: string) => void
} {
  const [level] = usePageQueryState('level')
  const [tab] = usePageQueryState('tab')
  const [order] = usePageQueryState('order')
  const [unit] = usePageQueryState('unit')
  const [q] = usePageQueryState('q')
  const [page] = usePageQueryState('page')
  const [claim] = usePageQueryState('claim')
  const update = usePageQueryUpdate()
  const go = useCallback(
    (to: Partial<PaperPlace>) => {
      const next = from(to)
      update(
        Object.fromEntries(
          Object.entries(next).map(([key, value]) => [
            key,
            (key === 'tab' && value === 'list') || (key === 'page' && value === 1)
              ? ''
              : String(value),
          ]),
        ),
        { history: 'claim' in to && to.claim !== '' ? 'push' : 'replace' },
      )
    },
    [update],
  )
  const turnTo = useCallback(
    (publication: string) =>
      update(
        {
          publication,
          level: '',
          tab: '',
          order: '',
          unit: '',
          q: '',
          page: '',
          claim: '',
        },
        { history: 'push' },
      ),
    [update],
  )
  return useMemo(
    () => ({
      level,
      tab: tab === 'parts' ? 'parts' : 'list',
      order,
      unit,
      q,
      page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
      claim,
      go,
      turnTo,
    }),
    [level, tab, order, unit, q, page, claim, go, turnTo],
  )
}
