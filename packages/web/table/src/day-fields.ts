import { lazy, useEffect } from 'react'
import type { Column } from './column.ts'

// The calendar a stretch of days is picked from is as large as the table over
// which it opens, and few who read a list ever open it: it is fetched once the
// page has come to rest, or at the latest when it is asked for.

const load = () => import('./DayFields.tsx')

export const DayFields = lazy(() => load().then((one) => ({ default: one.DayFields })))

/** fetches it for a list with a column of days, while nothing else is going on */
export const useDayFieldsReady = (columns: readonly Column[]) => {
  const wanted = columns.some(({ kind }) => kind === 'date' || kind === 'moment')
  useEffect(() => {
    if (!wanted) return
    const fetchIt = () => void load().catch(() => {})
    if (typeof requestIdleCallback === 'undefined') {
      const timer = setTimeout(fetchIt, 2_000)
      return () => clearTimeout(timer)
    }
    const waiting = requestIdleCallback(fetchIt)
    return () => cancelIdleCallback(waiting)
  }, [wanted])
}
