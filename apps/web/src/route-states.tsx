import { useEffect, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  drawerSignOut,
  surfaceLabel,
  type BrowserSurface,
  type DrawerSignOutContext,
} from '@qualy/ui-contract'
import { Failure, ProblemOf, UiSlot, useManifest } from '@qualy/web-runtime'

import { Button } from '@qualy/ui/button'
import { ResourceState } from '@qualy/ui/resource-state'
import { webRelease } from './release.ts'
import { HomeLink, useWayHome } from './way-home.tsx'
import * as commonMessages from '@qualy/web-i18n/messages'

// What the host draws where the route tree has no page to show: a page or a
// shell still loading, a page's code that failed, an address that leads
// nowhere, and nothing to open at all. Every one of them is the same state
// a page draws for a record that is not there, with the ways out the host
// can offer.

export interface RouteStates {
  pageError: (retry: () => void, error: unknown) => React.ReactNode
  layoutError: (retry: () => void, error: unknown) => React.ReactNode
  componentMissing: (surface: BrowserSurface) => React.ReactNode
  notFound: (context: { homePath?: string; standalone: boolean }) => React.ReactNode
  nowhere: (entrance: string | undefined) => React.ReactNode
  empty: React.ReactNode
}

const styles = stylex.create({
  // no shell around it: the state is the viewport
  standalone: {
    minHeight: '100dvh',
  },
})

/** told to the way out that it is a screen's one action, not the drawer's last word */
const STANDALONE: DrawerSignOutContext = { standalone: true }

/**
 * The route-level states, in the reader's language, for the home the
 * manifest resolved; rebuilt when the locale changes, so no fallback keeps
 * the previous language.
 */
export function useRouteSlots(homePath: string | undefined): RouteStates {
  const manifest = useManifest()
  // With no shell there is no drawer, and so no way out of the session but
  // the one a screen offers itself: whoever owns sessions contributes it, and
  // a visitor who is not signed in has nothing to leave.
  const signedIn =
    manifest.viewer === 'authenticated' && (manifest.slots[drawerSignOut.key]?.length ?? 0) > 0
  return useMemo<RouteStates>(() => {
    const signOut = signedIn
      ? [<UiSlot key="sign-out" token={drawerSignOut} context={STANDALONE} />]
      : []
    return {
      // A page's code that failed is drawn as any page that cannot be shown
      // is: where the page would have been, with a retry and the way home.
      pageError: (retry, error) => <Failed error={error} onRetry={retry} homePath={homePath} />,
      layoutError: (retry, error) => (
        <Failed error={error} onRetry={retry} homePath={homePath} fullscreen />
      ),
      componentMissing: (surface) => (
        <MissingComponent surface={surface} title={commonMessages.component_missing()} />
      ),
      // The way out of a mistyped address is the home the route builder
      // resolved - one resolution, the same one the origin redirects to - so
      // a viewer with any page to open is always offered it. One with none
      // has no home and no shell around the state either - a stale link, a
      // bookmark, a reload of a page since taken away - and is offered the
      // session's own way out, as on the screen the origin shows them. The
      // same state a page draws for a record that is not there, since an
      // address that leads nowhere is one.
      notFound: ({ homePath: home, standalone }) => (
        <ResourceState
          kind="missing"
          title={commonMessages.page_notFoundTitle()}
          description={commonMessages.page_notFoundHint()}
          actions={home === undefined ? signOut : [<HomeLink key="home" to={home} primary />]}
          {...(standalone ? { xstyle: styles.standalone } : {})}
        />
      ),
      // No tenant is at this address, or none that is open: which of the two
      // is not said, nor that an address is a tenant's at all. Home is the
      // deployment's own address.
      nowhere: (entrance) => (
        <ResourceState
          kind="missing"
          title={commonMessages.page_notFoundTitle()}
          description={commonMessages.page_nowhereHint()}
          actions={
            entrance === undefined
              ? []
              : [
                  <Button key="entrance" asChild>
                    <a href={entrance}>{commonMessages.action_goHome()}</a>
                  </Button>,
                ]
          }
          xstyle={styles.standalone}
        />
      ),
      // No page to open at all: there is no shell either, so this is the
      // screen, and its one way out is the session's own.
      empty: (
        <ResourceState
          kind="denied"
          title={commonMessages.page_emptyTitle()}
          description={(signedIn
            ? commonMessages.page_emptySignedInHint
            : commonMessages.page_emptyHint)()}
          actions={signOut}
          xstyle={styles.standalone}
        />
      ),
    }
  }, [homePath, signedIn])
}

/**
 * A page, or the shell around it, whose code failed. Told as the server tells of one
 * that failed while it was drawn (rsc/route-error.tsx), whose html this may take the
 * place of: in the same words, with the same ways out and under the same number.
 */
function Failed({
  error,
  onRetry,
  homePath,
  fullscreen = false,
}: {
  error: unknown
  onRetry: () => void
  homePath: string | undefined
  fullscreen?: boolean
}) {
  const home = useWayHome(homePath)
  return (
    <Failure
      title={commonMessages.load_failedTitle()}
      description={commonMessages.load_failedHint()}
      onRetry={onRetry}
      actions={home === undefined ? [] : [<HomeLink key="home" to={home} />]}
      detail={<ProblemOf error={error} />}
      fullscreen={fullscreen}
    />
  )
}

// a surface the manifest named is not in this bundle: the reader is told the
// page cannot open, and the console is told which surface and in which
// release - a fact for whoever ships the bundle, never for the screen
function MissingComponent({ surface, title }: { surface: BrowserSurface; title: string }) {
  const label = surfaceLabel(surface)
  useEffect(() => {
    console.error(`[qualy] missing from this build: ${label} (release ${webRelease.releaseId})`)
  }, [label])
  return <Failure title={title} />
}
