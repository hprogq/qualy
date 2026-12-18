import '@qualy/browser-observability/bootstrap'
import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'
import { startTransition, StrictMode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import {
  unstable_getRSCStream as getRSCStream,
  unstable_RSCHydratedRouter as RSCHydratedRouter,
  type unstable_RSCPayload as RSCPayload,
} from 'react-router/dom'
import { startBrowserPlugins } from '@qualy/plugin-kit/browser'
import { browserPlugins } from 'virtual:qualy/browser-plugins'
import { renderedFetch } from '@qualy/web-runtime/rendered-fetch'
import { releases, webRelease } from '../release.ts'

// The page's half (docs/adr/0012-rsc-data-mode.md): the same start a
// page-rendered tab makes - the release protocol and the plugins' browser
// halves first - and then the document the server drew is taken over where
// it stands, rather than drawn again.

// every navigation says what every api request of the page says, and a
// refusal keeps the page as it is (rendered-fetch.ts)
const navigate = renderedFetch({
  identity: webRelease,
  release: releases,
  locale: document.documentElement.dataset['locale'] ?? '',
  onClientUnsupported: (reason) => releases.notifyClientUnsupported(reason),
})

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
 * Asked for once per address: should the two ever spell one address
 * differently, the page takes the document over rather than asking again
 * and again. Remembered for the tab, where storage allows it.
 */
const REDRAWN = 'qualy.redrawn'
const redrawnAlready = (): boolean => {
  try {
    if (sessionStorage.getItem(REDRAWN) === window.location.href) return true
    sessionStorage.setItem(REDRAWN, window.location.href)
    return false
  } catch {
    // with nowhere to remember it, never ask twice: take the document over
    return true
  }
}

if (!document.documentElement.hasAttribute('data-browser-unsupported')) {
  releases.start()
  startBrowserPlugins(browserPlugins, { release: webRelease })
  void createFromReadableStream<RSCPayload>(getRSCStream()).then((payload) => {
    // Drawn for an address the reader has already left: nothing on screen
    // is theirs to take over. The document of where they are is asked for
    // instead, and it is drawn for that address, so this happens once.
    if (!drawnHere(payload) && !redrawnAlready()) {
      window.location.replace(window.location.href)
      return
    }
    startTransition(() => {
      hydrateRoot(
        document,
        <StrictMode>
          <RSCHydratedRouter
            createFromReadableStream={createFromReadableStream}
            payload={payload}
            fetch={navigate}
          />
        </StrictMode>,
      )
    })
  })
}
