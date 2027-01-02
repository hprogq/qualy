'use client'
import { useContext, useRef, type ContextType, type ReactNode } from 'react'
import { UNSAFE_RouteContext as RouteContext } from 'react-router'

// The place of a page among the routes, held still while it is the same place.
//
// The router makes this anew with every change of its state, and a press on a
// link changes it several times before anything has arrived. Every link of a
// page reads it, and every page that reads its own address, so all of the page
// under it was drawn again each time, and the press was answered after that.
// What is read out of it - the routes matched, their addresses and what was
// matched in them - is the same until the reader is somewhere else, and then
// this says so. The same goes for what plugins put into the frames around a page.
//
// Nobody under it draws the routes inside it, so what it is not told of is that
// those changed (`outlet`).

type Place = ContextType<typeof RouteContext>

const sameParams = (
  one: Readonly<Record<string, string | undefined>>,
  other: Readonly<Record<string, string | undefined>>,
) => {
  const keys = Object.keys(one)
  return keys.length === Object.keys(other).length && keys.every((key) => one[key] === other[key])
}

export const samePlace = (one: Place, other: Place): boolean =>
  one === other ||
  (one.isDataRoute === other.isDataRoute &&
    one.matches.length === other.matches.length &&
    one.matches.every((match, at) => {
      const now = other.matches[at]!
      return (
        match.route.id === now.route.id &&
        match.route.index === now.route.index &&
        match.pathname === now.pathname &&
        match.pathnameBase === now.pathnameBase &&
        sameParams(match.params, now.params)
      )
    }))

export function SteadyRoute({ children }: { children: ReactNode }) {
  const now = useContext(RouteContext)
  const held = useRef<Place>(null)
  // the same answer for the same place, whichever of them is kept
  if (held.current === null || !samePlace(held.current, now))
    held.current = { ...now, outlet: null }
  return <RouteContext.Provider value={held.current}>{children}</RouteContext.Provider>
}
