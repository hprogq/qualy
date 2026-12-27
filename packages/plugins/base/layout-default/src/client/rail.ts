import { type MouseEvent, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

// What the rail shells share below the components: how an entry is ordered,
// when an entry's path counts as "here", how a parameterised path is filled
// from the route, and how the phone drawer keeps its open state.

export const byOrder = (a: { order?: number }, b: { order?: number }) =>
  (a.order ?? 0) - (b.order ?? 0)

/** whether some other entry of the rail lives under this one's path */
export const hasEntriesBelow = (path: string, all: readonly string[]) =>
  all.some((other) => other !== path && other.startsWith(`${path}/`))

/**
 * Whether an entry's path is the one being read - the same rule NavLink
 * applies, stated here for the bar that has to know before it draws.
 *
 * A bar that keeps only some of its entries has to decide whether what is
 * open is among them, and there is nothing to ask: the entries it dropped
 * were never rendered.
 */
export const isHere = (pathname: string, path: string, exact: boolean) =>
  exact ? pathname === path : pathname === path || pathname.startsWith(`${path}/`)

/** the entry's path with this route's parameters in it, or nothing if one is missing */
export const fill = (path: string, params: Readonly<Record<string, string | undefined>>) => {
  if (!path.includes(':')) return path
  const segments = path.split('/')
  const filled: string[] = []
  for (const segment of segments) {
    if (!segment.startsWith(':')) {
      filled.push(segment)
      continue
    }
    const value = params[segment.slice(1)]
    // an entry that cannot be addressed from here is not shown here: better
    // absent than pointing at a literal ":batchId"
    if (value === undefined) return undefined
    filled.push(encodeURIComponent(value))
  }
  return filled.join('/')
}

/**
 * Whether the navigation drawer is open, kept on the history entry rather
 * than in component state.
 *
 * On a phone the drawer is somewhere the reader went, and the back key is
 * how anybody leaves such a place: opening pushes an entry, and the system
 * back gesture pops it. Component state would make back leave the page
 * instead, which on a phone reads as the app closing on them. A page reached
 * through the drawer takes its entry, so that back leads to the page it was
 * opened over, and not to the drawer open again.
 */
const NAV_STATE = 'workspaceNav'
export function useNavDrawer() {
  const location = useLocation()
  const navigate = useNavigate()
  const stands = (location.state as Record<string, unknown> | null)?.[NAV_STATE] === true
  // what the reader just asked for, until the history says so too: the drawer
  // answers the press, and not the step the press takes there
  const [asked, setAsked] = useState<boolean | null>(null)
  if (asked === stands) setAsked(null)
  const show = () => {
    setAsked(true)
    void navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { state: { [NAV_STATE]: true } },
    )
  }
  const hide = () => {
    // consume the entry the drawer stands on, so closing and the back key
    // are the same move and history never fills with spent drawers
    setAsked(false)
    if (stands) void navigate(-1)
  }
  /** a link pressed in it, wherever it came from: the drawer is left with the press */
  const follow = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    const link = event.target instanceof Element ? event.target.closest('a') : null
    if (link === null || link.origin !== window.location.origin || link.download !== '') return
    if (link.target !== '' && link.target !== '_self') return
    event.preventDefault()
    const { pathname, search, hash } = link
    if (pathname === location.pathname && search === location.search) return hide()
    setAsked(false)
    void navigate({ pathname, search, hash }, { replace: stands })
  }
  return { open: asked ?? stands, show, hide, follow }
}
