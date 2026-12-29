import type { BasisFinding, BasisUse } from '@qualy/plugin-assessment/surfaces'
import type { Point } from '../points/use-points.ts'
import * as m from '#messages'

/** a point is known to whoever looks at the material before by this */
export const pointId = ({ id }: Pick<Point, 'id'>): string => `point:${id}`

export type Found = ReadonlyMap<string, BasisFinding>

const isDue = (found: Found, point: Point): boolean => found.get(pointId(point))?.use === 'unmet'

/** what does not hold first, and the rest as it was written down */
export const dueFirst = (points: readonly Point[], found: Found): readonly Point[] =>
  points.toSorted((a, b) => Number(isDue(found, b)) - Number(isDue(found, a)))

const WORDS: Readonly<Record<BasisUse, () => string>> = {
  met: m.claim_met,
  unmet: m.claim_unmet,
  unclear: m.claim_unclear,
  used: m.claim_used,
}
export const wordsForUse = (use: BasisUse): string => WORDS[use]()
