import type { Hints, HintSpot, HintTone } from './hints.ts'
import { toneOf } from './hints.ts'

// Places in the papers that stand out: always the ones where the material
// says something else, and whatever the reader pressed to see.

export interface LitPlace {
  readonly page: number
  readonly place: HintSpot['place']
  readonly tone: HintTone
  /** it is what the reader asked for */
  readonly on: boolean
}

/** what was pressed: which mark, and the places it stands on */
export interface Pointed {
  readonly key: string
  readonly spots: readonly HintSpot[]
  readonly tone: HintTone
}

/** by the file they are in */
export type Lit = ReadonlyMap<string, readonly LitPlace[]>

export const litOf = (
  hints: Hints | null,
  keys: readonly string[],
  pointed: Pointed | null,
): Lit => {
  const lit = new Map<string, LitPlace[]>()
  const met = new Set<string>()
  const add = (spots: readonly HintSpot[], tone: HintTone, on: boolean) => {
    for (const { attachmentId, page, place } of spots) {
      // one place that two marks stand on is drawn once, as the one pressed
      const seat = [attachmentId, page, ...(place ?? [])].join(' ')
      if (met.has(seat)) continue
      met.add(seat)
      lit.set(attachmentId, [...(lit.get(attachmentId) ?? []), { page, place, tone, on }])
    }
  }
  if (pointed !== null) add(pointed.spots, pointed.tone, true)
  if (hints !== null) {
    for (const key of keys) {
      const hint = hints.field(key)
      if (hint?.says === 'differs') add(hint.at, 'odd', false)
    }
    for (const one of hints.conditions) if (toneOf(one.says) === 'odd') add(one.at, 'odd', false)
  }
  return lit
}

/** where a place is once its paper was turned, a quarter at a time to the right */
export const turnedPlace = (
  [l, t, r, b]: NonNullable<HintSpot['place']>,
  turns: number,
): readonly [number, number, number, number] => {
  switch (((turns % 4) + 4) % 4) {
    case 1:
      return [1000 - b, l, 1000 - t, r]
    case 2:
      return [1000 - r, 1000 - b, 1000 - l, 1000 - t]
    case 3:
      return [t, 1000 - r, b, 1000 - l]
    default:
      return [l, t, r, b]
  }
}
