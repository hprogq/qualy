import { spanWord } from '../claims/words.ts'
import { LAST } from './acts.ts'
import * as m from '#messages'

// What is left of something, in the words every page uses.

const two = (value: number) => String(value).padStart(2, '0')

/** its two largest units, and by the second in its last minutes */
export const leftWord = (ms: number): string =>
  ms < LAST ? `${two(Math.floor(ms / 60_000))}:${two(Math.floor(ms / 1000) % 60)}` : spanWord(ms)

/** one figure of it, for where there is room for no more than that */
export const leftFigure = (ms: number): string => {
  const hour = 3_600_000
  return ms < LAST
    ? leftWord(ms)
    : ms >= 24 * hour
      ? m.times_unitDays({ count: Math.floor(ms / (24 * hour)) })
      : ms >= hour
        ? m.times_unitHours({ count: Math.floor(ms / hour) })
        : m.times_unitMinutes({ count: Math.floor(ms / 60_000) })
}
