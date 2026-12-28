import type { BasisUse } from '@qualy/plugin-assessment/surfaces'
import type { Point } from '../points/use-points.ts'
import * as m from '#messages'

/** a point is known to whoever looks at the material before by this */
export const pointId = ({ id }: Pick<Point, 'id'>): string => `point:${id}`
export const clauseId = ({ key }: { readonly key: string }): string => `clause:${key}`

export type Uses = ReadonlyMap<string, BasisUse>

/** what somebody has to see first */
const RANK: Readonly<Record<BasisUse, number>> = { unmet: 0, unclear: 1, used: 2, met: 3 }
const rankOf = (uses: Uses, point: Point): number => {
  const use = uses.get(pointId(point))
  return use === undefined ? 4 : RANK[use]
}

/** the points in the order in which they matter to this claim, and otherwise in their own */
export const byUse = (points: readonly Point[], uses: Uses): readonly Point[] =>
  points.toSorted((a, b) => rankOf(uses, a) - rankOf(uses, b))

/** as many as stand there where none of them asks to be seen before the others */
const FIRST = 5

/** the points worth seeing without being asked for: the ones that had a part in it, or else the first */
export const firstOf = (points: readonly Point[], uses: Uses): readonly Point[] => {
  const ordered = byUse(points, uses)
  const telling = ordered.filter((point) => rankOf(uses, point) < RANK.met)
  return telling.length > 0 ? telling : ordered.slice(0, FIRST)
}

const WORDS: Readonly<Record<BasisUse, () => string>> = {
  met: m.claim_met,
  unmet: m.claim_unmet,
  unclear: m.claim_unclear,
  used: m.claim_used,
}
export const wordsForUse = (use: BasisUse): string => WORDS[use]()
