import { spanOf } from '@qualy/ui/instant'
import * as m from '@qualy/web-i18n/messages'

/** a length of time in its two largest units, the smaller left out when it is nothing */
export const spanWord = (ms: number): string => {
  const { unit, value, rest } = spanOf(ms)
  switch (unit) {
    case 'days':
      return rest > 0
        ? m.span_daysHours({ days: value, hours: rest })
        : m.span_days({ days: value })
    case 'hours':
      return rest > 0
        ? m.span_hoursMinutes({ hours: value, minutes: rest })
        : m.span_hours({ hours: value })
    case 'minutes':
      return m.span_minutes({ minutes: value })
    default:
      return m.span_moment()
  }
}

/** the same in its largest unit alone, where one glance down a list compares many of them */
export const briefSpan = (ms: number): string => {
  const { unit, value } = spanOf(ms)
  switch (unit) {
    case 'days':
      return m.span_days({ days: value })
    case 'hours':
      return m.span_hours({ hours: value })
    default:
      return spanWord(ms)
  }
}
