import { createContext, useContext } from 'react'
import { calendarDaysBetween, dayKeyOf, readableZone, wallClockOf, yearOf } from '@qualy/ui/instant'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import * as m from '@qualy/web-i18n/messages'
import { useDocumentNow, useDocumentZone } from './document-now.tsx'

// When something happens, said as shortly as it can be said without becoming
// ambiguous.
//
// Two moments may fall on the same day, so the minute is never dropped.
// Everything above it is: the year goes when it is this year, and the date of
// the far edge goes when both edges fall on one day - "8月10日 02:17 — 07:01"
// says exactly what the long form said, in half the width of a column that has
// none to spare.
//
// Read on the clock of the part of the page it stands in, where that has one
// of its own: a round belongs to a place, and its times are that place's. The
// rest is read on the reader's.

export const ClockZoneContext = createContext<string | undefined>(undefined)

/** the zone whose clock this part of the page is read on; unset for the reader's own */
export const useClockZone = (): string | undefined => useContext(ClockZoneContext)

/**
 * The zone this page is read in, by its name, for whoever has to be told it:
 * the one the server drew with until the page is taken over, the device's own
 * after.
 */
export const useReaderZone = (): string =>
  useDocumentZone() ?? new Intl.DateTimeFormat().resolvedOptions().timeZone

export interface When {
  /** the day alone, with its year only where that is not this one */
  day: (at: number) => string
  /** the minute alone, for a place that names the day itself */
  time: (at: number) => string
  /** a day and a minute, as short as it can be */
  moment: (at: number) => string
  /** the same, where today and yesterday are said by name and another year by its days alone */
  lately: (at: number) => string
  /** the same for an end: midnight belongs to the day it ends, not the one it begins */
  until: (at: number) => string
  /** the same of a day close by: which of two years it is in is plain, and is not said */
  near: (at: number) => string
  /** an end still to come, in the middle of a sentence: today and tomorrow are said by name */
  due: (at: number) => string
  /** the day an end belongs to */
  dayUntil: (at: number) => string
  /** both edges of a span, with everything repeated between them dropped */
  span: (from: number | null, to: number | null) => string | null
}

/** as far off as a day is close by: the same day of the other year is further than that */
const NEAR = 200 * 86_400_000

export const useWhen = (zone?: string): When => {
  const locale = useLocale()
  const own = useClockZone()
  const readers = useDocumentZone()
  const now = useDocumentNow()
  const clock = zone === undefined ? (own ?? readers) : readableZone(zone)
  const thisYear = yearOf(now, clock)

  const day = (at: number) =>
    formatDateTime(
      new Date(at),
      locale,
      yearOf(at, clock) === thisYear ? 'short-month-day' : 'short-date',
      clock,
    )
  const near = (at: number) =>
    Math.abs(at - now) < NEAR
      ? formatDateTime(new Date(at), locale, 'short-month-day', clock)
      : day(at)
  const time = (at: number) => formatDateTime(new Date(at), locale, 'clock-local', clock)
  const moment = (at: number) => `${day(at)} ${time(at)}`
  const midnight = (at: number) => {
    const { hour, minute, second } = wallClockOf(at, clock)
    return hour === 0 && minute === 0 && second === 0
  }
  const sameDay = (a: number, b: number) => dayKeyOf(a, clock) === dayKeyOf(b, clock)

  return {
    day,
    near,
    time,
    moment,
    lately: (at) => {
      const ago = calendarDaysBetween(at, now, clock)
      if (ago === 0) return m.when_today({ time: time(at) })
      if (ago === 1) return m.when_yesterday({ time: time(at) })
      return yearOf(at, clock) === thisYear ? moment(at) : day(at)
    },
    until: (at) => (midnight(at) ? m.when_endOf({ day: day(at - 1) }) : moment(at)),
    due: (at) => {
      const whole = midnight(at)
      const ahead = calendarDaysBetween(now, whole ? at - 1 : at, clock)
      if (ahead !== 0 && ahead !== 1) {
        return whole ? m.when_endOf({ day: near(at - 1) }) : `${near(at)} ${time(at)}`
      }
      return whole
        ? m.when_endOf({ day: ahead === 0 ? m.when_thisDay() : m.when_nextDay() })
        : ahead === 0
          ? m.when_dueToday({ time: time(at) })
          : m.when_dueTomorrow({ time: time(at) })
    },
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
