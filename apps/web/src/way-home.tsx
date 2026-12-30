import { Link, useLocation } from 'react-router'
import { Button } from '@qualy/ui/button'
import * as messages from '@qualy/web-i18n/messages'

// Home, as a way out of something that could not be shown. Offered wherever that
// is somewhere else: from home itself it leads nowhere, and asking again is what
// there is to do. Every state of a page goes by the same rule, the one a server
// drew and the one that takes its place in the browser.

/** where home is from here; nothing where this is home, or there is none to go to */
export const useWayHome = (homePath: string | undefined): string | undefined => {
  const { pathname } = useLocation()
  const here = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  return homePath === undefined || here === homePath ? undefined : homePath
}

export function HomeLink({ to, primary = false }: { to: string; primary?: boolean }) {
  return (
    <Button asChild variant={primary ? 'default' : 'outline'}>
      <Link to={to}>{messages.action_goHome()}</Link>
    </Button>
  )
}
