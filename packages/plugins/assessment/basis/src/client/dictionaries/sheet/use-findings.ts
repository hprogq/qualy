import { startTransition, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { type Findings, findingsOf, isLongRead, readThrough } from './findings.ts'
import type { Sheet } from './state.ts'

/**
 * What is the matter with the list on the page. A long one that has just come
 * is read a little at a time, and until that is done (`behind`) what is said
 * is said of the list before it, or nothing is.
 */
export const useFindings = (
  sheet: Sheet | null,
): { readonly findings: Findings | null; readonly behind: boolean } => {
  const settled = useDeferredValue(sheet)
  const [read, setRead] = useState<Sheet | null>(null)
  const behind = useMemo(
    () => settled !== null && settled !== read && isLongRead(settled),
    [settled, read],
  )
  const last = useRef<Sheet | null>(null)
  const of = behind ? last.current : settled
  useEffect(() => {
    last.current = of
  }, [of])
  useEffect(() => {
    if (!behind || settled === null) return
    const left = new AbortController()
    void readThrough(settled, left.signal).then((whole) => {
      if (whole) startTransition(() => setRead(settled))
    })
    return () => left.abort()
  }, [behind, settled])
  return { findings: useMemo(() => (of === null ? null : findingsOf(of)), [of]), behind }
}
