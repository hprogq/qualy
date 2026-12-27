import { formatDateTime, useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { useNow } from './use-now.ts'
import { calendarDaysBetween, dayKeyOf, yearOf } from '@qualy/ui/instant'
import { useClockZone } from '@qualy/web-runtime/when'

// Things that happened, a day at a time, on the batch's own calendar.

export interface DayOf<Row> {
  readonly key: string
  /** the first of them, which the day is named by */
  readonly at: number
  readonly rows: readonly Row[]
}

/** the rows as they come, broken where the day changes */
export const byDay = <Row>(
  rows: readonly Row[],
  atOf: (row: Row) => number,
  zone: string | undefined,
): readonly DayOf<Row>[] => {
  const days: { readonly key: string; readonly at: number; readonly rows: Row[] }[] = []
  for (const row of rows) {
    const at = atOf(row)
    const key = dayKeyOf(at, zone)
    const last = days.at(-1)
    if (last?.key === key) last.rows.push(row)
    else days.push({ key, at, rows: [row] })
  }
  return days
}

/** a day by its date, and beside it how it lies to today: the word for it, or its weekday */
export const useDayName = (): ((at: number) => {
  readonly name: string
  readonly aside: string
}) => {
  const locale = useLocale()
  const zone = useClockZone()
  const now = useNow()
  return (at) => {
    const back = calendarDaysBetween(at, now, zone)
    return {
      name: formatDateTime(
        new Date(at),
        locale,
        yearOf(at, zone) === yearOf(now, zone) ? 'month-day' : 'long-date',
        zone,
      ),
      aside:
        back === 0
          ? m.overview_today()
          : back === 1
            ? m.overview_yesterday()
            : formatDateTime(new Date(at), locale, 'weekday-short', zone),
    }
  }
}
