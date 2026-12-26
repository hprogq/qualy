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

import { along, seatsOf } from './seats.ts'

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
  /** it stands against the end of the strip, however wide that turns out */
  readonly atEnd: boolean
}

export interface Axis {
  readonly pieces: readonly AxisPiece[]
  readonly names: readonly AxisWord[]
  readonly days: readonly AxisWord[]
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
    const taken: { from: number; to: number; text: string; strong: boolean; atEnd: boolean }[] = []
    return {
      put: (from: number, text: string, strong = false, atEnd = false): boolean => {
        const to = from + widthOf(text) / wide
        if (to > count + 1.5 || taken.some((one) => from < one.to && to > one.from)) return false
        taken.push({ from, to, text, strong, atEnd })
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
            atEnd: one.atEnd,
          })),
    }
  }
  const fits = (text: string) => Math.max(0, Math.floor(count - widthOf(text) / wide + 1))
  const names = line()
  const days = line()
  const today = seat(now)
  const latestFor = fits(input.today)
  days.put(Math.min(today, latestFor), input.today, true, today >= latestFor)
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
        if (names.put(fits(text), text, false, true)) break
      continue
    }
    const from = seat(stage.from)
    if (names.put(from, stage.name, stage === inForce)) days.put(from, input.dayOf(stage.from))
  }
  return { pieces, names: names.words(), days: days.words() }
}
