'use client'

import { type ReactNode, useLayoutEffect, useRef } from 'react'

import { Fresh } from './standing.ts'

/**
 * A page somebody has just gone to. They have waited for it already, so what
 * is still missing of it is said with the first of it and not a moment later;
 * what begins to wait on it afterwards is a part of a page that is there.
 */
export function FreshPage({ children }: { children: ReactNode }) {
  const fresh = useRef(true)
  useLayoutEffect(() => {
    fresh.current = false
  }, [])
  return <Fresh value={fresh}>{children}</Fresh>
}
