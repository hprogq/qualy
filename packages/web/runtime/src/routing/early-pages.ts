import { aboutToOpen, answeredAhead, openPagesWith } from './pages-ahead.ts'
import { pageAt, sameFrames } from './placed-pages.ts'
import { framesStillHere, stillHere } from './revisit.ts'

// A page asked for before its link is pressed (docs/adr/0012-rsc-data-mode.md).
//
// Between a pointer coming to rest on a link and the press there is a tenth
// of a second or two, and most of a page can be fetched in it: what the
// server draws, and the code its parts come in. So a page is asked for as
// the router would ask for it, at the moment somebody is about to, and the
// router is handed the answer when it does ask. Nothing on the page depends
// on it - what was asked for in vain is let go, and what failed is asked for
// again by the router, which says so where it fails.

/** how long an answer may wait for the press; past it the page is asked for anew */
const USABLE_MS = 15_000
/** as many answers as wait at once; the oldest makes room */
const WAITING = 4

interface Early {
  readonly at: number
  readonly given: AbortController
  response: Promise<Response | undefined>
}

type Fetch = (request: Request) => Promise<Response>
type Decode = (stream: ReadableStream<Uint8Array>, options?: never) => Promise<unknown>

let asking: ((href: string, pressed: boolean) => void) | undefined

/**
 * Asks for the page an address opens, unless it is here or was just asked for. Its
 * code is asked for with the press and not by a pointer resting on a link: where
 * code does not come the page on screen cannot go on (release.ts), and nobody is to
 * be stopped in what they are doing for having passed over a link.
 */
export const askEarly = (href: string, pressed: boolean): void => asking?.(href, pressed)

/** where the router asks the server for a page (react-router `singleFetchUrl`) */
const flightOf = (to: URL): string | undefined => {
  const next = pageAt(to.pathname)
  if (next === undefined || to.pathname === '/') return undefined
  const url = new URL(to.href)
  url.hash = ''
  url.pathname = `${to.pathname.replace(/\/$/, '')}.rsc`
  if (sameFrames(window.location.pathname, to.pathname) || framesStillHere(to.pathname)) {
    url.searchParams.set('_routes', `page:${next.page.id}`)
  }
  return url.href
}

/**
 * The page's fetch and decoder, answering from what was asked for early
 * where there is something: both are handed to the router in place of the
 * plain ones.
 */
export const withEarlyPages = <D>(options: {
  readonly fetch: Fetch
  /** asks the same ahead of the press, and says nothing of what it is refused */
  readonly ahead: (request: Request) => Promise<Response | undefined>
  readonly decode: D
}): { readonly fetch: Fetch; readonly decode: D } => {
  const waiting = new Map<string, Early>()
  const decoded = new WeakMap<ReadableStream, Promise<unknown>>()
  const decode = options.decode as unknown as Decode
  const drop = (key: string) => {
    waiting.get(key)?.given.abort()
    waiting.delete(key)
  }
  /** begins to read an answer, for the router to find it read; nothing for one that holds nothing */
  const opened = (response: Response): Response | undefined => {
    const { body } = response
    if (body === null) return undefined
    if (decoded.has(body)) return response
    // read as it comes, so that the code it names is fetched as well
    const payload = decode(body)
    payload.catch(() => {})
    // The router brings it back by its body, which has to be this one
    // then: WebKit makes another object of it once the first is let go
    // of, and the page would have been read twice, the second time empty.
    decoded.set(body, payload)
    Object.defineProperty(response, 'body', { value: body })
    return response
  }
  const open = (early: Early) => {
    early.response = early.response.then((response) =>
      response === undefined ? undefined : opened(response),
    )
  }
  openPagesWith(opened)
  asking = (href, pressed) => {
    const to = new URL(href, window.location.href)
    if (to.origin !== window.location.origin || to.pathname === window.location.pathname) return
    if (stillHere(to.pathname) || aboutToOpen(to, pressed)) return
    const key = flightOf(to)
    if (key === undefined) return
    const before = waiting.get(key)
    if (before !== undefined && Date.now() - before.at < USABLE_MS) {
      if (pressed) open(before)
      return
    }
    drop(key)
    while (waiting.size >= WAITING) drop(waiting.keys().next().value!)
    const given = new AbortController()
    const early: Early = {
      at: Date.now(),
      given,
      response: options.ahead(new Request(key, { signal: given.signal })).catch(() => undefined),
    }
    waiting.set(key, early)
    if (pressed) open(early)
  }
  return {
    fetch: async (request) => {
      const early = request.method === 'GET' ? waiting.get(request.url) : undefined
      if (early === undefined) return (await answeredAhead(request)) ?? options.fetch(request)
      waiting.delete(request.url)
      if (Date.now() - early.at >= USABLE_MS) {
        early.given.abort()
        return options.fetch(request)
      }
      const cancelled = () => early.given.abort()
      request.signal.addEventListener('abort', cancelled, { once: true })
      const response = await early.response
      return response ?? options.fetch(request)
    },
    decode: ((stream: ReadableStream<Uint8Array>, given?: never) => {
      const read = decoded.get(stream)
      return read ?? decode(stream, given)
    }) as unknown as D,
  }
}
