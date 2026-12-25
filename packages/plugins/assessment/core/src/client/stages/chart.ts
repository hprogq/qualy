import type { Stage } from './plan.ts'
import { DAY, dayOf, HOUR } from './wall.ts'

// The stages of a round against time: dates across, a stage to a line, each
// from where it begins to where it ends.
//
// One stage may last half a year and the next an afternoon, so any part of it
// can be looked at closer, and what the dates are counted in follows from how
// much room a day has. Everything here is reckoned on the round's wall
// (wall.ts), where a day is a day.

/** a stretch of time, in what the wall shows */
export interface Stretch {
  readonly from: number
  readonly to: number
}

export const spanOf = ({ from, to }: Stretch): number => to - from

/** a stage as it is drawn: its edges on the wall, the last one's open */
export interface Drawn {
  readonly id: string
  readonly at: number | null
  readonly until: number | null
}

/**
 * The whole of it: from the day the first stage begins to a while after the
 * last one does, for the last one to be seen though nobody says when it ends.
 */
export const wholeOf = (stages: readonly Drawn[], now: number): Stretch => {
  const times = stages.flatMap(({ at }) => at ?? [])
  const from = dayOf(Math.min(now, ...times))
  const last = times.at(-1) ?? now
  const beyond = Math.max(2.5 * DAY, (last - from) * 0.06)
  return { from, to: Math.ceil((Math.max(last, now) + beyond) / DAY) * DAY }
}

/** no closer than this, for a stretch of the axis to hold dates at all */
export const closestTo = (whole: Stretch): number => Math.min(1.5 * DAY, spanOf(whole))

/** a stretch so wide, kept within the whole */
export const within = (whole: Stretch, from: number, wide: number): Stretch => {
  const span = Math.max(closestTo(whole), Math.min(spanOf(whole), wide))
  const at = Math.max(whole.from, Math.min(whole.to - span, from))
  return { from: at, to: at + span }
}

/** closer by so much, or further off, about a moment that stays where it is */
export const closer = (whole: Stretch, view: Stretch, by: number, about: number): Stretch => {
  const span = Math.max(closestTo(whole), Math.min(spanOf(whole), spanOf(view) / by))
  return within(whole, about - ((about - view.from) * span) / spanOf(view), span)
}

/** a stage narrower than this says too little of itself */
const THIN = 14

/**
 * What is looked at first: all of it, unless what is over fills the most of
 * that and leaves the stages to come too thin; then it begins with the one in
 * force.
 */
export const firstView = (
  stages: readonly Drawn[],
  current: number,
  now: number,
  whole: Stretch,
  width: number,
): Stretch => {
  const ahead = stages.flatMap(({ at, until }) =>
    at !== null && until !== null && until > now ? [((until - at) / spanOf(whole)) * width] : [],
  )
  const from = stages[current]?.at ?? null
  if (from === null || Math.min(...ahead) >= THIN) return whole
  const near = Math.max(whole.from, from - (whole.to - from) * 0.08)
  return whole.to - near < spanOf(whole) * 0.7 ? { from: near, to: whole.to } : whole
}

/** how far along a stretch something is, in hundredths */
export const spotIn = (view: Stretch, at: number): number => ((at - view.from) / spanOf(view)) * 100

// ---- the dates over it ----

type Unit = 'year' | 'month' | 'half' | 'week' | 'day' | 'hours'

/** what the upper line of dates counts in, and the lower one */
export interface Scale {
  readonly over: 'year' | 'month' | 'day'
  readonly under: Unit
  /** how many of the lower unit from one to the next */
  readonly step: number
}

/** what dates are counted in where a day has so much room */
export const scaleOf = (perDay: number): Scale =>
  perDay >= 380
    ? { over: 'day', under: 'hours', step: 3 }
    : perDay >= 190
      ? { over: 'day', under: 'hours', step: 6 }
      : perDay >= 130
        ? { over: 'day', under: 'hours', step: 12 }
        : perDay >= 21
          ? { over: 'month', under: 'day', step: 1 }
          : perDay >= 5
            ? { over: 'month', under: 'week', step: 1 }
            : perDay >= 1.9
              ? { over: 'month', under: 'half', step: 1 }
              : perDay >= 0.9
                ? { over: 'year', under: 'month', step: 1 }
                : perDay >= 0.3
                  ? { over: 'year', under: 'month', step: 3 }
                  : { over: 'year', under: 'year', step: 1 }

const monthsOn = (at: number, more: number) => {
  const on = new Date(at)
  return Date.UTC(on.getUTCFullYear(), on.getUTCMonth() + more, 1)
}
const yearsOn = (at: number, more: number) => Date.UTC(new Date(at).getUTCFullYear() + more, 0, 1)

const run = (first: number, to: number, next: (at: number) => number): readonly number[] => {
  const all: number[] = []
  for (let at = first; at < to; at = next(at)) all.push(at)
  return all
}

/** where each unit begins, from the one the stretch begins in */
const startsOf = (unit: Unit, step: number, { from, to }: Stretch): readonly number[] => {
  switch (unit) {
    case 'year':
      return run(yearsOn(from, 0), to, (at) => yearsOn(at, 1))
    case 'month':
      return run(monthsOn(from, 0), to, (at) => monthsOn(at, 1)).filter(
        (at) => new Date(at).getUTCMonth() % step === 0,
      )
    case 'half':
      return run(monthsOn(from, 0), to, (at) =>
        new Date(at).getUTCDate() === 1 ? at + 15 * DAY : monthsOn(at, 1),
      )
    case 'week':
      return run(dayOf(from), to, (at) => at + DAY).filter((at) => new Date(at).getUTCDay() === 1)
    case 'day':
      return run(dayOf(from), to, (at) => at + DAY)
    case 'hours':
      return run(dayOf(from), to, (at) => at + step * HOUR)
  }
}

/** the room the name of an upper unit takes, and that of a month which says its year as well */
const ROOM = { day: 74, year: 48, month: 34 } as const
const ROOM_WITH_YEAR = 70

export interface Over {
  readonly at: number
  /** what is in sight of it */
  readonly from: number
  readonly to: number
  /** a month that says its year: the first to be named, and the first of a year */
  readonly full: boolean
}

/**
 * The names of the upper line: each stands where its unit begins and takes the
 * room it needs, so the one behind it is left out where that runs into it. A
 * unit that began before what is in sight is named only while the rest of it
 * has the room.
 */
const namedIn = (starts: readonly number[], over: Scale['over'], view: Stretch, width: number) => {
  const px = (at: number) => ((at - view.from) / spanOf(view)) * width
  const all: Over[] = []
  let clear = 0
  for (const [index, at] of starts.entries()) {
    const from = Math.max(view.from, at)
    const to = Math.min(view.to, starts[index + 1] ?? view.to)
    const full = over === 'month' && (all.length === 0 || new Date(at).getUTCMonth() === 0)
    const end = px(from) + (full ? ROOM_WITH_YEAR : ROOM[over])
    if (px(from) < clear || end > (at < view.from ? px(to) : width)) continue
    all.push({ at, from, to, full })
    clear = end
  }
  if (all.length > 0 || starts.length === 0) return all
  // alone it is named, whatever room it has
  return [
    { at: starts[0]!, from: view.from, to: Math.min(view.to, starts[1] ?? view.to), full: true },
  ]
}

export interface Dates {
  readonly scale: Scale
  readonly over: readonly Over[]
  readonly under: readonly number[]
  /** where the days nobody works begin, for two days each; none where a day is a hair */
  readonly rest: readonly number[]
  /** where a line is drawn down through all of it */
  readonly lines: readonly number[]
}

export const datesOf = (view: Stretch, width: number): Dates => {
  const perDay = (width * DAY) / spanOf(view)
  const scale = scaleOf(perDay)
  const starts = startsOf(scale.over, 1, view)
  return {
    scale,
    over: namedIn(starts, scale.over, view, width),
    under: startsOf(scale.under, scale.step, view).filter(
      // a date stands in the middle of its day, and half of one is enough to say it
      (at) => at >= view.from - (scale.under === 'day' ? DAY / 2 : 0),
    ),
    rest:
      perDay < 5
        ? []
        : run(dayOf(view.from) - 2 * DAY, view.to, (at) => at + DAY).filter(
            (at) => new Date(at).getUTCDay() === 6 && at + 2 * DAY > view.from,
          ),
    lines:
      scale.over === 'day' || scale.under !== 'day' ? starts.filter((at) => at > view.from) : [],
  }
}

/** a day nobody works, on most walls */
export const isRest = (at: number): boolean => [0, 6].includes(new Date(at).getUTCDay())

// ---- a stage on its line ----

/** how much room some words take in the print of a bar */
export const roomFor = (words: string): number =>
  [...words].reduce((sum, letter) => sum + (letter.charCodeAt(0) > 255 ? 13 : 7.6), 18)

/** ending further along than this, it has its words in front of it */
const BESIDE_ROOM = 82

export interface Bar {
  /** its edges, in hundredths; past the edges of what is looked at they are not cut off */
  readonly from: number
  readonly to: number
  /** and what of it is in sight */
  readonly seenFrom: number
  readonly seenTo: number
  /** nobody says when it ends */
  readonly open: boolean
  /** how long it is, said inside it, or beside it where it is too short to hold that */
  readonly says: { readonly words: string; readonly where: 'inside' | 'after' | 'before' } | null
}

export type Placement =
  | { readonly kind: 'bar'; readonly bar: Bar }
  /** it is not in sight: which way it lies */
  | { readonly kind: 'away'; readonly side: 'before' | 'after' }

/** where a stage stands in what is looked at; null for one without a time */
export const placeOf = (
  stage: Drawn,
  view: Stretch,
  whole: Stretch,
  width: number,
  long: string | null,
): Placement | null => {
  if (stage.at === null) return null
  const from = spotIn(view, stage.at)
  const to = spotIn(view, stage.until ?? whole.to)
  if (to <= 0.2) return { kind: 'away', side: 'before' }
  if (from >= 99.8) return { kind: 'away', side: 'after' }
  const seenFrom = Math.max(0, from)
  const seenTo = Math.min(100, to)
  const holds = long !== null && ((seenTo - seenFrom) / 100) * width > roomFor(long)
  return {
    kind: 'bar',
    bar: {
      from,
      to,
      seenFrom,
      seenTo,
      open: stage.until === null,
      says:
        long === null
          ? null
          : { words: long, where: holds ? 'inside' : seenTo < BESIDE_ROOM ? 'after' : 'before' },
    },
  }
}

/** what coming closer comes closer to: the stages in sight too short to be read, or now, or the middle */
export const aimOf = (
  stages: readonly Drawn[],
  view: Stretch,
  now: number,
  width: number,
): number => {
  const short = stages.flatMap(({ at, until }) =>
    at !== null &&
    until !== null &&
    until > view.from &&
    at < view.to &&
    ((until - at) / spanOf(view)) * width < 26
      ? [(at + until) / 2]
      : [],
  )
  if (short.length > 0) return short.reduce((sum, at) => sum + at, 0) / short.length
  return now > view.from && now < view.to ? now : (view.from + view.to) / 2
}

/** the stages as they are drawn, with one of them held somewhere else */
export const drawnOf = (
  stages: readonly Stage[],
  wall: (at: number) => number,
  held: { readonly id: string; readonly at: number } | null,
): readonly Drawn[] => {
  const at = (stage: Stage | undefined) =>
    stage === undefined || stage.at === null
      ? null
      : stage.id === held?.id
        ? held.at
        : wall(stage.at)
  return stages.map((stage, index) => ({
    id: stage.id,
    at: at(stage),
    until: at(stages[index + 1]),
  }))
}

/** a day narrower than this has no room for its hours */
const HOURLY = 48

/**
 * Where an edge that is dragged comes to rest: by whole days, at the hour it
 * was, where a day is small on the screen, and by the hour otherwise. It stays
 * behind the stage before it, and behind now.
 */
export const restingAt = (from: number, by: number, perPixel: number, least: number): number =>
  Math.max(
    least + HOUR,
    DAY / perPixel < HOURLY
      ? from + Math.round(by / DAY) * DAY
      : Math.round((from + by) / HOUR) * HOUR,
  )
