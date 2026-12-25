// When a round is likely to be done with, told from how long the steps ahead
// of it have taken in this very batch.
//
// Medians rather than averages, because a few claims nobody got round to for
// weeks would move an average and say nothing about the next one. And nothing
// at all where too little has been seen: a date somebody plans by must not be
// made up from three claims.

/** the fewest claims a step must have been seen to take its time over */
export const ENOUGH = 10

const middle = (sorted: readonly number[]): number => {
  const at = (sorted.length - 1) / 2
  return (sorted[Math.floor(at)]! + sorted[Math.ceil(at)]!) / 2
}

/** half of these took no longer; null where there are too few to say */
export const medianOf = (durations: readonly number[]): number | null =>
  durations.length < ENOUGH ? null : middle([...durations].sort((a, b) => a - b))

/**
 * How much longer a step is likely to take that has waited this long
 * already: of the claims that waited at least as long, half were done within
 * this much more.
 */
export const remainingOf = (durations: readonly number[], waited: number): number | null => {
  const longer = medianOf(durations.filter((one) => one >= waited))
  return longer === null ? null : longer - waited
}

/** milliseconds until the last of these steps is likely to be done with */
export const forecastOf = (input: {
  /** how long it has waited at the step it stands at, and how long others took there */
  readonly here: { readonly waited: number; readonly durations: readonly number[] }
  /** the same of each step after it */
  readonly ahead: readonly (readonly number[])[]
}): number | null => {
  const first = remainingOf(input.here.durations, input.here.waited)
  if (first === null) return null
  let total = first
  for (const durations of input.ahead) {
    const median = medianOf(durations)
    if (median === null) return null
    total += median
  }
  return total
}
