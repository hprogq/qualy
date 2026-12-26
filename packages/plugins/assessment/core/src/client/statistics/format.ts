import { useLocale } from '@qualy/web-i18n'
import { amountOf } from '../../statistics/figures.ts'
import { points } from '../claims/words.ts'
import * as m from '#messages'

// How the figures of the statistics are written: with a true minus sign, and
// with no more digits than anybody compares them by.

/** hundredths as points */
export const score = (value: number): string => points(amountOf(value))

/** the same with its sign, as the distance from something */
export const apart = (value: number): string =>
  Math.round(value) === 0 ? '0.00' : value > 0 ? `+${score(value)}` : score(value)

/** a part of one in per cent */
export const percent = (part: number, digits = 1): string => {
  const said = Math.abs(part * 100).toFixed(digits)
  return part < 0 && Number(said) !== 0 ? `−${said}%` : `${said}%`
}

/** a difference of two shares, in points of a per cent */
export const pointsApart = (part: number): string => {
  const said = Math.abs(part * 100).toFixed(1)
  return Number(said) === 0 ? '0.0' : `${part > 0 ? '+' : '−'}${said}`
}

/**
 * How long something took: minutes up to an hour, hours to a tenth of one up
 * to a day, and from there on days and whole hours.
 */
export const lasting = (seconds: number): string => {
  const hours = seconds / 3600
  if (seconds < 30) return m.statistics_underMinute()
  if (hours < 1) return m.statistics_minutes({ minutes: Math.round(seconds / 60) })
  if (hours < 23.95) return m.statistics_hours({ hours: Number(hours.toFixed(1)) })
  const whole = Math.round(hours)
  const days = Math.floor(whole / 24)
  const rest = whole % 24
  return rest === 0 ? m.statistics_days({ days }) : m.statistics_daysHours({ days, hours: rest })
}

/** a whole number, with the thousands set apart */
export const useWhole = (): ((value: number) => string) => {
  const format = new Intl.NumberFormat(useLocale(), { maximumFractionDigits: 0 })
  return (value) => format.format(value)
}
