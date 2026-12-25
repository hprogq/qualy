import { localToInstant, wallClockOf } from '@qualy/ui/instant'

// Days as a batch counts them, on its own zone's calendar (zone.ts).
//
// Apart from the hooks that hand a screen its batch's zone, because a page a
// server draws reads the calendar too, where there is no screen yet.

/**
 * The zone as the batch stored it, or nothing when this browser cannot read
 * it. Zones are checked against the database's own list when they are
 * written; one this browser's tz data does not know must not take the page
 * down, and the device's clock is the fallback.
 */
export const readableZone = (zone: string | null | undefined): string | undefined => {
  if (zone === null || zone === undefined || zone === '') return undefined
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: zone })
    return zone
  } catch {
    return undefined
  }
}

export const pad = (part: number) => String(part).padStart(2, '0')

/** the calendar day a moment falls on in the zone, as YYYY-MM-DD */
export const dayKeyOf = (at: number, zone: string | undefined): string => {
  const wall = wallClockOf(at, zone)
  return `${String(wall.year)}-${pad(wall.month)}-${pad(wall.day)}`
}

/** the year a moment falls in, in the zone */
export const yearOf = (at: number, zone: string | undefined): number => wallClockOf(at, zone).year

/**
 * Whole calendar days from `from` to `to`, counted on the zone's calendar:
 * 23:50 and 00:10 the next morning are a day apart, though twenty minutes
 * separate them.
 */
export const calendarDaysBetween = (from: number, to: number, zone: string | undefined): number => {
  const dayOf = (at: number) => {
    const wall = wallClockOf(at, zone)
    return Date.UTC(wall.year, wall.month - 1, wall.day)
  }
  return Math.round((dayOf(to) - dayOf(from)) / 86_400_000)
}

/** when the day began that is this many days before the one `at` falls on */
export const dayBegan = (at: number, zone: string | undefined, back = 0): number => {
  const [year, month, day] = dayKeyOf(at, zone).split('-').map(Number)
  // counted on the calendar alone: a day is not always twenty-four hours
  const key = new Date(Date.UTC(year!, month! - 1, day! - back)).toISOString().slice(0, 10)
  return Date.parse(localToInstant(`${key}T00:00`, zone)!)
}
