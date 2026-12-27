import { matchPath, useLocation, useNavigation, useResolvedPath } from 'react-router'
import { useHydrating } from '../document/hydrating.ts'

export interface PendingNavigation {
  readonly selected: (current: boolean) => boolean
  readonly pending: boolean
}

/**
 * Whether an address is one of a path's, remembered for the few that are asked
 * about at once: every entry of a rail asks the same of all the others, twice for
 * each step of the reader's.
 */
const asked = new Map<string, boolean>()
const REMEMBERED = 400
const isOf = (path: string, end: boolean, pathname: string): boolean => {
  const key = `${path}\n${String(end)}\n${pathname}`
  const known = asked.get(key)
  if (known !== undefined) return known
  const is = matchPath({ path, end }, pathname) !== null
  if (asked.size >= REMEMBERED) asked.clear()
  asked.set(key, is)
  return is
}

// Follow the router rather than individual clicks: a new destination
// supersedes the last one, including while an RSC response is outstanding.
export function usePendingNavigation(
  to: string,
  end = true,
  sections?: readonly string[],
): PendingNavigation {
  const navigation = useNavigation()
  const location = useLocation()
  const target = useResolvedPath(to)
  // One may be asked for while the browser is still taking over what the server
  // drew, which knew of none: it is told of in the render after.
  const hydrating = useHydrating()
  const pathname = hydrating ? undefined : navigation.location?.pathname
  const destination =
    pathname !== undefined &&
    pathname !== location.pathname &&
    (sections === undefined ||
      sections.some((path) =>
        isOf(
          path,
          path === '/' || sections.some((other) => other.startsWith(`${path}/`)),
          pathname,
        ),
      ))
      ? pathname
      : undefined
  const matches = (path: string) => isOf(target.pathname, end || target.pathname === '/', path)
  const next = destination !== undefined && matches(destination)
  return {
    // A destination outside this set does not change the outgoing rail.
    selected: (current) => (destination === undefined ? current : next),
    pending: next && !matches(location.pathname),
  }
}
