// A round from its first day on, as a strip of pieces: which stage each piece
// belongs to, where today is and where something falls due.
//
// Stages of one round last an afternoon or half a year, and drawn to one
// scale the short ones would be nothing. So a stage gets pieces by how long
// it lasts, but never fewer than a few, and a moment is placed within its own
// stage. A stage is named, with the day it begins, only where that has room;
// the one in force first, then what comes, then what is behind.
//
// Pure: the drawing gives the number of pieces there is room for and how wide
// each is, and gets back pieces and words with their places.

const DAY = 86_400_000

export interface AxisStage {
  readonly name: string
  /** when it began or is to begin; null while nobody has said */
  readonly from: number | null
}

export interface AxisPiece {
  readonly tone: 'past' | 'now' | 'ahead' | 'due' | 'other-due'
  /** where a stage begins, or something falls due */
  readonly tall: boolean
}

export interface AxisWord {
  readonly text: string
  /** the piece it begins at, and the one it has to end before */
  readonly from: number
  readonly to: number
  /** the stage in force, or today */
  readonly strong: boolean
}

export interface Axis {
  readonly pieces: readonly AxisPiece[]
  readonly names: readonly AxisWord[]
  readonly days: readonly AxisWord[]
}

/** where each edge falls, in pieces, when no stretch may have fewer than a few of them */
const seatsOf = (edges: readonly number[], count: number): readonly number[] => {
  const lengths = edges.slice(1).map((edge, index) => edge - edges[index]!)
  const least = Math.min(count / 12.5, (count / lengths.length) * 0.7)
  const fixed = new Set<number>()
  for (;;) {
    const total = lengths.reduce((sum, one, index) => sum + (fixed.has(index) ? 0 : one), 0)
    const room = count - fixed.size * least
    const short = lengths.flatMap((one, index) =>
      !fixed.has(index) && (total === 0 || (one / total) * room < least) ? [index] : [],
    )
    if (short.length === 0) break
    for (const index of short) fixed.add(index)
    // all of them short: they share the room as it is
    if (fixed.size === lengths.length) break
  }
  const all = fixed.size === lengths.length
  const total = lengths.reduce((sum, one, index) => sum + (fixed.has(index) ? 0 : one), 0)
  const room = count - fixed.size * least
  const seats = [0]
  lengths.forEach((one, index) => {
    const wide = all ? count / lengths.length : fixed.has(index) ? least : (one / total) * room
    seats.push(seats[index]! + wide)
  })
  return seats
}

/** what lies at `x` along `from`, as its place along `to`, stretch by stretch */
const along = (from: readonly number[], to: readonly number[], x: number): number => {
  const last = from.length - 2
  let at = 0
  while (at < last && x >= from[at + 1]!) at += 1
  const [a, b] = [from[at]!, from[at + 1]!]
  const share = b === a ? 0 : (x - a) / (b - a)
  return to[at]! + share * (to[at + 1]! - to[at]!)
}

/** how wide some words are in the small print of the strip, near enough to keep them apart */
const widthOf = (text: string): number =>
  [...text].reduce((sum, letter) => sum + (letter.charCodeAt(0) > 255 ? 12.5 : 7.4), 14)

export const axisOf = (input: {
  readonly stages: readonly AxisStage[]
  readonly now: number
  /** which stage is in force; -1 while none is */
  readonly current: number
  readonly dues: readonly number[]
  /** the one the reader is at, which the others stand back for */
  readonly near: number | null
  readonly count: number
  /** how wide one piece is with the gap after it */
  readonly wide: number
  readonly today: string
  readonly dayOf: (at: number) => string
  readonly undated: (name: string) => string
}): Axis => {
  const { stages, now, count, wide } = input
  const known = stages.flatMap((stage, index) =>
    stage.from === null ? [] : [{ name: stage.name, from: stage.from, index }],
  )
  const first = known[0]
  if (first === undefined) return { pieces: [], names: [], days: [] }
  const last = known.at(-1)!
  // nobody says when the last stage ends: it is drawn as long as it needs to
  // be to be seen, and to hold today and what falls due in it
  const whole = Math.max(last.from, now) - first.from
  const latest = Math.max(last.from, now, ...input.dues)
  const end = latest + Math.max(DAY, whole * 0.08)
  const edges = [...known.map((stage) => stage.from), end]
  const seats = seatsOf(edges, count)
  const seat = (at: number) =>
    Math.max(0, Math.min(count - 1, Math.round(along(edges, seats, Math.max(first.from, at)))))
  const next = stages.slice(input.current + 1).find((stage) => stage.from !== null)?.from ?? null
  const begins = new Set(known.map((stage) => seat(stage.from)))
  const dues = new Set(input.dues.map(seat))
  const near = input.near === null ? null : seat(input.near)
  const pieces = Array.from({ length: count }, (_, piece): AxisPiece => {
    const at = along(seats, edges, piece + 0.5)
    const due = dues.has(piece)
    return {
      tall: due || begins.has(piece),
      tone: due
        ? near !== null && near !== piece
          ? 'other-due'
          : 'due'
        : at < now
          ? 'past'
          : input.current !== -1 && next !== null && at < next
            ? 'now'
            : 'ahead',
    }
  })

  /** words on one line, each put down only where no other is in its way */
  const line = () => {
    const taken: { from: number; to: number; text: string; strong: boolean }[] = []
    return {
      put: (from: number, text: string, strong = false): boolean => {
        const to = from + widthOf(text) / wide
        if (to > count + 1.5 || taken.some((one) => from < one.to && to > one.from)) return false
        taken.push({ from, to, text, strong })
        return true
      },
      words: (): readonly AxisWord[] =>
        taken
          .toSorted((a, b) => a.from - b.from)
          .map((one, index, all) => ({
            text: one.text,
            from: one.from,
            to: all[index + 1]?.from ?? count,
            strong: one.strong,
          })),
    }
  }
  const fits = (text: string) => Math.max(0, Math.floor(count - widthOf(text) / wide + 1))
  const names = line()
  const days = line()
  days.put(Math.min(seat(now), fits(input.today)), input.today, true)
  const inForce = stages[input.current]
  const at = stages.indexOf(inForce as AxisStage)
  const order = [
    ...(inForce === undefined ? [] : [inForce]),
    ...stages.slice(at + 1),
    ...stages.slice(0, Math.max(0, at)).toReversed(),
  ]
  let undated = false
  for (const stage of order) {
    if (stage.from === null) {
      // the next one nobody has set a time for stands at the end; the ones
      // after it say nothing the plan does not
      if (undated) continue
      undated = true
      for (const text of [input.undated(stage.name), stage.name])
        if (names.put(fits(text), text)) break
      continue
    }
    const from = seat(stage.from)
    if (names.put(from, stage.name, stage === inForce)) days.put(from, input.dayOf(stage.from))
  }
  return { pieces, names: names.words(), days: days.words() }
}
