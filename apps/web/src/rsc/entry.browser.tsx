import '@qualy/browser-observability/bootstrap'
import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'
import { startTransition, StrictMode, useLayoutEffect, type ReactNode } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import {
  unstable_getRSCStream as getRSCStream,
  unstable_RSCHydratedRouter as RSCHydratedRouter,
  type unstable_RSCPayload as RSCPayload,
} from 'react-router/dom'
import { startBrowserPlugins } from '@qualy/plugin-kit/browser'
import { browserPlugins } from 'virtual:qualy/browser-plugins'
import { withEarlyPages } from '@qualy/web-runtime/early-pages'
import { askPagesWith } from '@qualy/web-runtime/pages-ahead'
import { renderedAhead, renderedFetch } from '@qualy/web-runtime/rendered-fetch'
import { releases, webRelease } from '../release.ts'
import { uncaught, unreadable } from './uncaught.ts'

// The page's half (docs/adr/0012-rsc-data-mode.md): the same start a
// page-rendered tab makes - the release protocol and the plugins' browser
// halves first - and then the document the server drew is taken over where
// it stands, rather than drawn again.

// every navigation says what every api request of the page says, and a
// refusal keeps the page as it is (rendered-fetch.ts)
const page = { identity: webRelease, locale: document.documentElement.dataset['locale'] ?? '' }
const navigate = renderedFetch({
  ...page,
  release: releases,
  onClientUnsupported: (reason) => releases.notifyClientUnsupported(reason),
})
// and a page somebody was about to open may be here before they press
const ahead = renderedAhead(page)
const pages = withEarlyPages({ fetch: navigate, ahead, decode: createFromReadableStream })
// Those a navigation leads to are held for the press. Not beside a development
// server, whose modules are no files of a build and change under the page.
if (import.meta.env.PROD) askPagesWith(ahead)

/**
 * Whether the reader is still at the address this document was drawn for.
 *
 * The back key pressed while a document loads can move the address before
 * the page takes the document over: one person's page arrives, and the
 * address already names the list behind it. The router built then holds a
 * page drawn for one address and a history standing at another, and its
 * first load for the address it is actually at never runs - the reader is
 * left looking at an outline that does not fill.
 */
const drawnHere = (payload: RSCPayload): boolean =>
  payload.type !== 'render' ||
  (payload.location.pathname === window.location.pathname &&
    payload.location.search === window.location.search)

/**
 * Asks for the document of the address the reader is at, where this one was
 * drawn for another. True when the page is about to be replaced.
 *
 * Once per address: should the two ever spell one address differently, the
 * page takes the document over rather than asking again and again. That is
 * remembered for the tab, where storage allows it, until a document is taken
 * over at the address it was drawn for.
 */
const REDRAWN = 'qualy.redrawn'
const redrawn = (payload: RSCPayload): boolean => {
  try {
    if (drawnHere(payload)) {
      sessionStorage.removeItem(REDRAWN)
      return false
    }
    if (sessionStorage.getItem(REDRAWN) === window.location.href) return false
    sessionStorage.setItem(REDRAWN, window.location.href)
  } catch {
    // with nowhere to remember it, never ask twice: take the document over
    return false
  }
  window.location.replace(window.location.href)
  return true
}

/**
 * Around the router, to look at the address once more when it is set up.
 *
 * Between the payload's arrival and the router's first look at the history,
 * nobody hears the back key: an address that moved in those moments is one
 * the router holds a page of another for, or does not know of at all. A
 * parent's layout effect runs after the one the router starts to listen in,
 * and in the same commit, so from here on every press is the router's own.
 */
const TakenOver = ({ payload, children }: { payload: RSCPayload; children: ReactNode }) => {
  useLayoutEffect(() => {
    redrawn(payload)
  }, [payload])
  return children
}

if (!document.documentElement.hasAttribute('data-browser-unsupported')) {
  releases.start()
  startBrowserPlugins(browserPlugins, { release: webRelease })
  const takeOver = (payload: RSCPayload) => {
    // Drawn for an address the reader has already left: nothing on screen
    // is theirs to take over. The document of where they are is asked for
    // instead, and it is drawn for that address, so this happens once.
    if (redrawn(payload)) return
    let root: Root | undefined
    startTransition(() => {
      root = hydrateRoot(
        document,
        <StrictMode>
          <TakenOver payload={payload}>
            <RSCHydratedRouter
              createFromReadableStream={pages.decode}
              payload={payload}
              fetch={pages.fetch}
            />
          </TakenOver>
        </StrictMode>,
        uncaught(() => root),
      )
    })
  }
  // react's own promise, not the language's: whoever does not ask is not told that it failed
  createFromReadableStream<RSCPayload>(getRSCStream()).then(takeOver, unreadable)
}
