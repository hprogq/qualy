import { Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { dayStart, daysUpTo, isZone } from '@qualy/date-format/days'

// The days a trail is read over: the last ninety on the calendar of whoever
// reads it, or the ones they chose among those.

/** as many days as a trail is told over */
export const DAYS = 90

export interface Period {
  /** when each of the last `DAYS` days began, and at the end when today is over */
  readonly days: readonly number[]
  /** the stretch that is looked at */
  readonly from: Date
  readonly until: Date
}

export const periodOf = Effect.fnUntraced(function* (
  asked: {
    readonly zone: string
    readonly from?: string | undefined
    readonly to?: string | undefined
  },
  now: number,
) {
  if (!isZone(asked.zone)) {
    return yield* new BadRequest({ message: `not a time zone: ${asked.zone}` })
  }
  const days = daysUpTo(now, DAYS, asked.zone)
  const at = Effect.fnUntraced(function* (day: string | undefined, after: number, usual: number) {
    if (day === undefined || day === '') return usual
    const began = dayStart(day, asked.zone, after)
    if (began === null) return yield* new BadRequest({ message: `not a day: ${day}` })
    return began
  })
  const from = yield* at(asked.from, 0, days[0]!)
  const until = yield* at(asked.to, 1, days.at(-1)!)
  return { days, from: new Date(from), until: new Date(until) } satisfies Period
})
