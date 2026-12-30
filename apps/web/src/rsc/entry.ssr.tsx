import { createFromReadableStream } from '@vitejs/plugin-rsc/ssr'
import { renderToReadableStream } from 'react-dom/server.edge'
import {
  unstable_routeRSCServerRequest as routeRSCServerRequest,
  unstable_RSCStaticRouter as RSCStaticRouter,
} from 'react-router'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { withDocumentLocale } from '@qualy/web-rsc/document-locale'
import {
  reportRenderFailure,
  type RenderCorrelation,
} from '@qualy/release-contract/render-diagnostics'
import { lastResortScript, orLastResort } from './last-resort.ts'

// The html half (docs/adr/0012-rsc-data-mode.md): the server components'
// answer, drawn once as html with the client components in it, for a reader
// to see before any script runs. Entered in the document's language on its
// own, since this is a module graph of its own.

/** more than any document weighs: every part of it that is ready goes in its place */
const WHOLE_DOCUMENT = 64 * 1024 * 1024

/** how long a page's scripts wait for the rest of its html before they start all the same */
const SCRIPTS_WAIT_MS = 400

/**
 * Starts the page's scripts once the page is there to be read.
 *
 * Everything they need is fetched from the first bytes on either way; what is
 * put off is running it, which takes the browser a tenth of a second at its
 * best and half of one on a phone, and draws nothing in the meantime. Begun as
 * soon as it had come, that fell between the frame of the page and what the
 * page says, whose html was there already. A page whose answer takes longer
 * than this is not waited for: its bar and its rail can be used by then. And
 * a reader who presses something is not made to wait at all.
 */
const onceItIsRead = (start: string): string =>
  `(function(go){var gone=false,once=function(){if(gone)return;gone=true;go()},drawn=function(){requestAnimationFrame(function(){setTimeout(once)})};setTimeout(once,${String(SCRIPTS_WAIT_MS)});['pointerdown','keydown'].forEach(function(kind){addEventListener(kind,once,{once:true,capture:true,passive:true})});if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',drawn);else drawn()})(function(){${start}})`

export const renderDocument = async (
  request: Request,
  serverResponse: Response,
  locale: SupportedLocale,
  /** the document's script nonce, for every inline script the html carries */
  nonce: string | undefined,
  correlation: RenderCorrelation,
  /** the way home from here; none where this is it */
  home: string | undefined,
): Promise<Response> => {
  const drawn = await draw(request, serverResponse, locale, nonce, correlation, home)
  // a personalised document is the reader's alone: never kept, by anybody
  const headers = new Headers(drawn.headers)
  headers.set('cache-control', 'private, no-store')
  return new Response(drawn.body, { status: drawn.status, statusText: drawn.statusText, headers })
}

const draw = (
  request: Request,
  serverResponse: Response,
  locale: SupportedLocale,
  nonce: string | undefined,
  correlation: RenderCorrelation,
  home: string | undefined,
): Promise<Response> =>
  withDocumentLocale(locale, () =>
    routeRSCServerRequest({
      request,
      serverResponse,
      createFromReadableStream,
      // the payload's own inline scripts, written into the html as it streams
      ...(nonce === undefined ? {} : { nonce }),
      async renderHTML(getPayload, options) {
        const start = orLastResort(await import.meta.viteRsc.loadBootstrapScriptContent('index'))
        const resort = lastResortScript({ locale, number: correlation.requestId, home })
        return withDocumentLocale(locale, () =>
          renderToReadableStream(<RSCStaticRouter getPayload={getPayload} nonce={nonce} />, {
            ...options,
            // the bootstrap script, and whatever react writes inline to stream the html
            ...(nonce === undefined ? {} : { nonce }),
            bootstrapScriptContent: `${resort};${import.meta.env.PROD ? onceItIsRead(start) : start}`,
            // What is drawn when the html goes is written where it stands. Left to
            // itself, react writes everything past its first 12 KB out of place and
            // has a script move it, the bar over a page included.
            progressiveChunkSize: WHOLE_DOCUMENT,
            signal: request.signal,
            onError(error: unknown) {
              // a reader who went away is the render ending, not failing
              if (request.signal.aborted) return
              reportRenderFailure('html', error, correlation)
            },
          }),
        )
      },
    }),
  )
