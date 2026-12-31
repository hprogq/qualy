import { type ComponentType, lazy, useEffect, useState } from 'react'

// A part of a page that is brought before anybody asks for it.
//
// `lazy` alone draws nothing the first time, though the code may have been here
// for a minute, and React keeps what stands in for it for 300 ms more. Whoever
// went on to the next page would look at an outline for a third of a second,
// with nothing to wait for.

export interface Brought<Props extends object> {
  /** the part: drawn at once where its code is here, and behind the nearest `Suspense` where it is not */
  readonly Part: ComponentType<Props>
  readonly bring: () => Promise<unknown>
}

export const broughtAhead = <Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): Brought<Props> => {
  let here: ComponentType<Props> | undefined
  const bring = () =>
    load().then((one) => {
      here = one
      return { default: one }
    })
  const Later = lazy(bring) as unknown as ComponentType<Props>
  function Part(props: Props) {
    // the one it began with is the one it goes on with: another would begin anew
    const [Now] = useState<ComponentType<Props>>(() => here ?? Later)
    return <Now {...props} />
  }
  return { Part, bring }
}

/** how long a page stands before what may be asked for on it is fetched */
const SETTLED_MS = 800

/** fetches these once the page has stood for a moment, while nobody waits for them */
export const useBringing = (...parts: readonly Pick<Brought<never>, 'bring'>[]): void => {
  const [all] = useState(parts)
  useEffect(() => {
    // one that could not be had is asked for again by whoever opens it
    const later = setTimeout(() => {
      for (const { bring } of all) bring().catch(() => {})
    }, SETTLED_MS)
    return () => clearTimeout(later)
  }, [all])
}
