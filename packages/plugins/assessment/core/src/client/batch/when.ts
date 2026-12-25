import { wallClockOf } from '@qualy/ui/instant'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { dayKeyOf, readableZone, useBatchZone, yearOf } from './zone.ts'

// When a stage runs, said as shortly as it can be said without becoming
// ambiguous.
//
// Two stages of one round can begin and end on the same day, so the minute
// is never dropped. Everything above it is: the year goes when it is this
// year, and the date of the far edge goes when both edges fall on one day -
// "8月10日 02:17 — 07:01" says exactly what the long form said, in half the
// width of a column that has none to spare.
//
// Read on the batch's clock: "this year" and "one day" are that clock's
// year and day. A screen that lists several rounds hands each row's zone in.

export interface When {
  /** the day alone, with its year only where that is not this one */
  day: (at: number) => string
  /** the minute alone, for a place that names the day itself */
  time: (at: number) => string
  /** a day and a minute, as short as it can be */
  moment: (at: number) => string
  /** the same for an end: midnight belongs to the day it ends, not the one it begins */
  until: (at: number) => string
  /** the day an end belongs to */
  dayUntil: (at: number) => string
  /** both edges of a span, with everything repeated between them dropped */
  span: (from: number | null, to: number | null) => string | null
}

export const useWhen = (zone?: string): When => {
  const locale = useLocale()
  const batchZone = useBatchZone()
  const clock = zone === undefined ? batchZone : readableZone(zone)
  const thisYear = yearOf(Date.now(), clock)

  const day = (at: number) =>
    formatDateTime(
      new Date(at),
      locale,
      yearOf(at, clock) === thisYear ? 'short-month-day' : 'short-date',
      clock,
    )
  const time = (at: number) => formatDateTime(new Date(at), locale, 'clock-local', clock)
  const moment = (at: number) => `${day(at)} ${time(at)}`
  const midnight = (at: number) => {
    const { hour, minute, second } = wallClockOf(at, clock)
    return hour === 0 && minute === 0 && second === 0
  }
  const sameDay = (a: number, b: number) => dayKeyOf(a, clock) === dayKeyOf(b, clock)

  return {
    day,
    time,
    moment,
    until: (at) => (midnight(at) ? m.when_endOf({ day: day(at - 1) }) : moment(at)),
    dayUntil: (at) => day(midnight(at) ? at - 1 : at),
    // both edges or nothing: a span with one end is a sentence, and the
    // caller is the one that knows how to say it
    span: (from, to) =>
      from === null || to === null
        ? null
        : sameDay(from, to)
          ? `${day(from)} ${time(from)} – ${time(to)}`
          : `${moment(from)} – ${moment(to)}`,
  }
}
