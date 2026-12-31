import {
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from 'react'

// A part of a page that is brought before anybody asks for it.
//
// `lazy` alone draws nothing the first time, though the code may have been here
// for a minute, and React keeps what stands in for it for 300 ms more. Whoever
// went on to the next page would look at an outline for a third of a second,
// with nothing to wait for.
//
// For whoever opens the page on such a part a server has drawn it already, and
// what it has drawn stays until the code is here. Whatever changes until then
// waits with it: a change that reached the part before would have React give up
// what is drawn for what stands in its place.

interface Meanwhile {
  /** what stands in the place of the part while its code is on its way; nothing, unless told */
  readonly meanwhile?: ReactNode
}

export interface Brought<Props extends object> {
  /** the part, drawn at once where its code is here */
  readonly Part: ComponentType<Props & Meanwhile>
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
  function Part(props: Props & Meanwhile) {
    // the one it began with is the one it goes on with: another would begin anew
    const [Now] = useState<ComponentType<Props>>(() => here ?? Later)
    const waiting = useDeferredValue(props)
    const said = here === undefined ? waiting : props
    return useMemo(() => {
      const { meanwhile = null, ...rest } = said
      return (
        <Suspense fallback={meanwhile}>
          <Now {...(rest as unknown as Props)} />
        </Suspense>
      )
    }, [Now, said])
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
