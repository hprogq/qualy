// How a reviewer's rate of passing claims is held against what is usual of
// such claims. Read by the page as by the server.
//
// With few claims chance alone makes a rate, so nobody is compared by fewer
// than a few dozen; and what chance may make of more is what the limits say.
// Marking whoever is outside of 95% would mark one in twenty who does nothing
// unusual, so only the wider limit names anybody.

/** the fewest claims somebody is compared by */
export const FEWEST = 20

/** how far chance alone goes, by standard errors, for 95% and 99.8% */
export const USUAL = 1.96
export const RARE = 3.09

export interface Compared {
  readonly judged: number
  readonly passed: number
  readonly expected: number
  readonly variance: number
}

export const isCompared = ({ judged }: Pick<Compared, 'judged'>): boolean => judged >= FEWEST

/** how far the rate is from the usual one, as a part of one */
export const offBy = ({ judged, passed, expected }: Compared): number =>
  (passed - expected) / judged

/** how far it may be by chance */
export const chanceOf = (
  { judged, variance }: Pick<Compared, 'judged' | 'variance'>,
  sure: number,
): number => (sure * Math.sqrt(variance)) / judged

export const isRare = (one: Compared): boolean =>
  isCompared(one) && Math.abs(offBy(one)) > chanceOf(one, RARE)
