import type { FlowStage } from '../batch/flow.ts'
import { along, seatsOf } from './seats.ts'

// A round from its first day on, as a strip of so many pieces.
//
// Stages of one round last an afternoon or half a year, and drawn to one scale
// the short ones would be nothing. So a stage gets pieces by how long it lasts,
// but never fewer than a few, and a moment is placed within its own stage.
// Every strip of a round is laid out by this, so what stands under one another
// in two of them is the same moment.

const DAY = 86_400_000

export interface Scale {
  readonly count: number
  /** the piece a moment falls in */
  readonly seat: (at: number) => number
  readonly today: number
  /** each piece of the round itself: where in it, and whether a stage begins there */
  readonly pieces: readonly {
    readonly tone: 'past' | 'now' | 'ahead'
    readonly begins: boolean
  }[]
  /** the stages somebody has set a time for, with the piece each begins at */
  readonly stages: readonly {
    readonly index: number
    readonly name: string
    readonly seat: number
  }[]
}

/** null while no stage has a time */
export const scaleOf = (stages: readonly FlowStage[], now: number, count: number): Scale | null => {
  const known = stages.flatMap((stage, index) =>
    stage.at === null ? [] : [{ index, name: stage.name, from: stage.at }],
  )
  const first = known[0]
  if (first === undefined) return null
  // nobody says when the last stage ends: it is drawn as long as it needs to
  // be to be seen, and to hold today
  const latest = Math.max(known.at(-1)!.from, now)
  const edges = [
    ...known.map((stage) => stage.from),
    latest + Math.max(DAY, (latest - first.from) * 0.08),
  ]
  const seats = seatsOf(edges, count)
  const seat = (at: number) =>
    Math.max(0, Math.min(count - 1, Math.round(along(edges, seats, Math.max(first.from, at)))))
  const today = seat(now)
  const current = stages.find((stage) => stage.status === 'current')
  const until = current?.until == null ? null : seat(current.until)
  const begins = new Set(known.map((stage) => seat(stage.from)))
  return {
    count,
    seat,
    today,
    stages: known.map(({ index, name, from }) => ({ index, name, seat: seat(from) })),
    pieces: Array.from({ length: count }, (_, piece) => ({
      begins: begins.has(piece),
      tone:
        piece < today
          ? 'past'
          : current !== undefined && (piece === today || (until !== null && piece < until))
            ? 'now'
            : 'ahead',
    })),
  }
}

/** how wide a name is in the small print over a strip, near enough to keep two apart */
const widthOf = (name: string): number =>
  [...name].reduce((sum, letter) => sum + (letter.charCodeAt(0) > 255 ? 13 : 7.5), 14)

/**
 * The stages whose names have room over a strip so many pixels wide, each at the
 * piece it begins at: the one in force first, then what comes, then what is
 * behind.
 */
export const placed = (scale: Scale, current: number, wide: number): ReadonlySet<number> => {
  const taken: { readonly from: number; readonly to: number; readonly index: number }[] = []
  const order = [
    ...scale.stages.filter((stage) => stage.index === current),
    ...scale.stages.filter((stage) => stage.index > current),
    ...scale.stages.filter((stage) => stage.index < current).toReversed(),
  ]
  for (const { index, name, seat } of order) {
    const from = (seat / scale.count) * wide
    const to = from + widthOf(name)
    if (to <= wide + 14 && taken.every((one) => to <= one.from || from >= one.to))
      taken.push({ from, to, index })
  }
  return new Set(taken.map(({ index }) => index))
}
