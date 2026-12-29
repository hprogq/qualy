import type { HintSpot, HintTone } from './hints.ts'

// Places in the papers that stand out: those of the one hint the reader is at,
// and no others. All of them at once would say nothing about any.

export interface LitPlace {
  readonly page: number
  readonly place: HintSpot['place']
  readonly tone: HintTone
}

/** the hint the reader is at, and the places it stands on */
export interface Pointed {
  readonly key: string
  readonly spots: readonly HintSpot[]
  readonly tone: HintTone
}

/** by the file they are in */
export type Lit = ReadonlyMap<string, readonly LitPlace[]>

export const litOf = (pointed: Pointed | null): Lit => {
  const lit = new Map<string, LitPlace[]>()
  for (const { attachmentId, page, place } of pointed?.spots ?? [])
    lit.set(attachmentId, [...(lit.get(attachmentId) ?? []), { page, place, tone: pointed!.tone }])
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
