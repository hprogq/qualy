import type { Stage } from './plan.ts'
import { roomFor } from './chart.ts'

// The stages of a round in one line: each as wide as it lasts, and none too
// narrow to be read or pressed.

export interface RulerPart {
  readonly index: number
  /** its edges, in hundredths */
  readonly from: number
  readonly to: number
  /** its name fits in it */
  readonly named: boolean
  /** how far in its name begins, so that the line saying now does not run through it */
  readonly inset: number
}

export interface RulerDate {
  readonly index: number
  readonly text: string
  /** where it begins, so that it stands in the middle of its edge or within the line, in pixels */
  readonly left: number
}

export interface Ruler {
  readonly parts: readonly RulerPart[]
  /** the days written under it, each where it has room beside the others */
  readonly dated: readonly RulerDate[]
  /** where now is; null while nothing is in force */
  readonly now: number | null
}

/** as long as it needs to be to be seen, for the last one and whatever has no end */
const OPEN = 0.08
/** dates stand so far apart */
const APART = 8
/** a name begins so far in, and so far behind the line that says now */
const INSET = 10
const BEHIND = 8

/** each its share of the room by how long it is, and none less than it needs */
const sharesOf = (longs: readonly number[], least: readonly number[], room: number) => {
  const fixed = new Set<number>()
  for (;;) {
    const rest = longs.reduce((sum, one, index) => sum + (fixed.has(index) ? 0 : one), 0)
    const free = room - [...fixed].reduce((sum, index) => sum + least[index]!, 0)
    const share = (index: number) =>
      fixed.has(index) || rest === 0 ? least[index]! : (longs[index]! / rest) * free
    const short = longs.flatMap((_, index) =>
      !fixed.has(index) && share(index) < least[index]! ? [index] : [],
    )
    if (short.length === 0) return longs.map((_, index) => share(index))
    for (const index of short) fixed.add(index)
  }
}

/** the line about one of them, which is read before the others */
export const rulerOf = (
  stages: readonly Stage[],
  hot: number,
  now: number,
  room: number,
  /** the day a stage begins on, as short as it can be said */
  dayOf: (at: number) => string,
): Ruler => {
  const set = stages.flatMap((stage, index) =>
    stage.at === null ? [] : [{ stage, index, at: stage.at }],
  )
  if (set.length === 0) return { parts: [], dated: [], now: null }
  const first = set[0]!.at
  const last = set.at(-1)!.at
  const whole = Math.max(last, now) - first
  const beyond = Math.max(86_400_000, whole * OPEN)
  const longs = set.map(({ stage, at }) =>
    Math.max(1, (stage.until ?? Math.max(at, now) + beyond) - at),
  )
  const at = set.findIndex(({ index }) => index === hot)
  const names = set.map(({ stage }) => roomFor(stage.name))
  const least =
    names.reduce((sum, one) => sum + one, 0) <= room
      ? names
      : names.map((name, index) =>
          index === at || index === at + 1
            ? Math.min(name, room * 0.24)
            : Math.min(22, (room / set.length) * 0.7),
        )
  const shares = sharesOf(longs, least, room)
  const total = shares.reduce((sum, one) => sum + one, 0)
  const here = set.findIndex(({ stage }) => stage.standing === 'now')
  const gone = here === -1 ? null : Math.min(1, Math.max(0, (now - set[here]!.at) / longs[here]!))
  let run = 0
  const parts = set.map(({ index }, at): RulerPart => {
    const from = (run / total) * 100
    const wide = shares[at]!
    run += wide
    const words = names[at]! - 18
    const needle = at === here && gone !== null ? gone * wide : null
    const behind = needle === null ? 0 : needle + BEHIND
    const crossed = needle !== null && needle > INSET - 4 && needle < INSET + words + 4
    return {
      index,
      from,
      to: (run / total) * 100,
      named: wide >= names[at]! - 4,
      inset: crossed && behind + words + 4 <= wide ? behind : INSET,
    }
  })
  const dates = set.map(({ at: day }, here) => {
    const text = dayOf(day)
    const wide = roomFor(text) - 18
    const spot = (parts[here]!.from / 100) * room
    return {
      index: parts[here]!.index,
      text,
      wide,
      left: Math.max(0, Math.min(room - wide, spot - wide / 2)),
    }
  })
  // the edges of the one it is about are said first, the others where they fit between
  const dated: (typeof dates)[number][] = []
  for (const one of [dates[at], dates[at + 1], ...dates]) {
    if (
      one !== undefined &&
      dated.every(
        (two) => one.left > two.left + two.wide + APART || two.left > one.left + one.wide + APART,
      )
    ) {
      dated.push(one)
    }
  }
  const part = parts[here]
  return {
    parts,
    dated: dated
      .toSorted((a, b) => a.left - b.left)
      .map(({ index, text, left }) => ({ index, text, left })),
    now: part === undefined || gone === null ? null : part.from + (part.to - part.from) * gone,
  }
}
