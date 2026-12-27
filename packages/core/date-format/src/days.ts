import { TZDate } from '@date-fns/tz'

// Days as somebody in one zone counts them. Pure, and read by a server as well
// as by a browser.

/** whether this is the name of a zone that can be read */
export const isZone = (name: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name })
    return true
  } catch {
    return false
  }
}

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/

/** when a day begins in a zone; null for what is no day */
export const dayStart = (key: string, zone: string, after = 0): number | null => {
  const [, year, month, day] = (DAY_KEY.exec(key) ?? []).map(Number)
  if (year === undefined || month === undefined || day === undefined) return null
  const began = new TZDate(year, month - 1, day, zone)
  // the thirtieth of February is no day of March
  return began.getMonth() === month - 1 && began.getDate() === day
    ? new TZDate(year, month - 1, day + after, zone).getTime()
    : null
}

/**
 * When each of so many days begins in a zone, the last of them the one `at`
 * falls on, and at the end when that one is over.
 */
export const daysUpTo = (at: number, many: number, zone: string): readonly number[] => {
  const last = new TZDate(at, zone)
  return Array.from({ length: many + 1 }, (_, index) =>
    new TZDate(
      last.getFullYear(),
      last.getMonth(),
      last.getDate() - many + 1 + index,
      zone,
    ).getTime(),
  )
}

/** the day a moment falls on in a zone, as YYYY-MM-DD */
export const dayKey = (at: number, zone: string): string => {
  const day = new TZDate(at, zone)
  const two = (part: number) => String(part).padStart(2, '0')
  return `${String(day.getFullYear())}-${two(day.getMonth() + 1)}-${two(day.getDate())}`
}
