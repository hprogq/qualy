/** what became of a long list handed over a part at a time */
export interface Handed<One, Done> {
  /** the answer to each part that went through, in order */
  readonly done: readonly Done[]
  /** what was not handed over any more, and what stopped it; nothing where all of it went through */
  readonly left: readonly One[]
  readonly stopped: unknown
}

/**
 * Hands a list over a part at a time, one request after another, where one
 * request takes only so many. A part that went through is never handed over
 * again, whatever stops one after it: the rest comes back with what stopped
 * it. Stopped at the first, nothing was done, and that is the whole answer.
 */
export const inParts = async <One, Done>(
  all: readonly One[],
  most: number,
  send: (part: readonly One[]) => Promise<Done>,
  /** told after each part how many of them went through */
  onPart: (many: number) => void = () => {},
): Promise<Handed<One, Done>> => {
  const done: Done[] = []
  for (let at = 0; at < all.length; at += most) {
    try {
      done.push(await send(all.slice(at, at + most)))
      onPart(Math.min(all.length, at + most))
    } catch (stopped) {
      if (done.length === 0) throw stopped
      return { done, left: all.slice(at), stopped }
    }
  }
  return { done, left: [], stopped: null }
}
