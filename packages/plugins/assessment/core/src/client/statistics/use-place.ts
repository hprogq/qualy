import { useCallback, useMemo } from 'react'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { amountOf } from '../../statistics/figures.ts'
import {
  FIRST_WITHIN,
  FIRST_QUOTA,
  quotaWord,
  type StatisticsPlace,
  statisticsPlaceOf,
} from './reads.ts'

export interface StatisticsAt extends StatisticsPlace {
  readonly go: (to: Partial<StatisticsPlace>) => void
}

/** what of the statistics somebody reads, kept in the address of the page */
export const useStatisticsPlace = (): StatisticsAt => {
  const [tab] = usePageQueryState('tab')
  const [of] = usePageQueryState('of')
  const [units] = usePageQueryState('units')
  const [top] = usePageQueryState('top')
  const [near] = usePageQueryState('near')
  const update = usePageQueryUpdate()
  const place = useMemo(() => {
    const said: Record<string, string> = { tab, of, units, top, near }
    return statisticsPlaceOf((key) => said[key])
  }, [tab, of, units, top, near])
  const go = useCallback(
    (to: Partial<StatisticsPlace>) =>
      update(
        {
          ...(to.tab === undefined ? {} : { tab: to.tab === 'scores' ? '' : to.tab }),
          ...(to.source === undefined ? {} : { of: to.source ?? '' }),
          ...(to.unitIds === undefined ? {} : { units: to.unitIds.join(',') }),
          ...(to.quota === undefined
            ? {}
            : { top: quotaWord(to.quota) === quotaWord(FIRST_QUOTA) ? '' : quotaWord(to.quota) }),
          ...(to.within === undefined
            ? {}
            : { near: to.within === FIRST_WITHIN ? '' : amountOf(to.within) }),
        },
        // another tab is a page to come back from; what is told on one is not
        { history: to.tab === undefined ? 'replace' : 'push' },
      ),
    [update],
  )
  return useMemo(() => ({ ...place, go }), [place, go])
}
