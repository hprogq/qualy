import { momentOfReading, readingAtMoment } from '@qualy/ui/instant'

// Days are counted on the round's own wall: two days on is the same hour two
// days on, whatever the clocks did in between. So whatever is moved, drawn or
// put on a calendar is reckoned in what the wall shows, as one number, and
// only turned into a moment where it is kept.

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** what the wall shows at a moment */
export const wallOf = (at: number, zone: string | undefined): number => readingAtMoment(at, zone)

/** the moment the wall shows this; in an hour the clocks leave out, the first there is after it */
export const momentOf = (wall: number, zone: string | undefined): number =>
  momentOfReading(wall, zone)

/** the day a wall reading falls on, from its midnight */
export const dayOf = (wall: number): number => Math.floor(wall / DAY) * DAY

const two = (part: number) => String(part).padStart(2, '0')

/** the hour and minute of a wall reading, as they are typed */
export const hourOf = (wall: number): string => {
  const on = new Date(wall)
  return `${two(on.getUTCHours())}:${two(on.getUTCMinutes())}`
}
