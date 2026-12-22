// One person may try only so many formulas at a time, over all their windows,
// and a request past that is turned away at once. It is about the moment, not
// the formula: asked again a little later it passes, so nobody has to be told.

const WAITS_MS = [400, 800, 1600, 3000, 5000]

const isBusy = (error: unknown) =>
  (error as { _tag?: unknown } | null | undefined)?._tag === 'ASSESSMENT_FORMULA_AUTHORING_BUSY'

/** asks again while there is no room, for as long as the answer is wanted */
export const whileBusy = async <T>(ask: () => Promise<T>, wanted: () => boolean): Promise<T> => {
  for (const wait of WAITS_MS) {
    try {
      return await ask()
    } catch (error) {
      if (!isBusy(error) || !wanted()) throw error
      await new Promise((resolve) => setTimeout(resolve, wait))
      if (!wanted()) throw error
    }
  }
  return ask()
}
