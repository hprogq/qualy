import {
  PAGES_AHEAD_MAX,
  pagesAheadHref,
  type PageAhead,
  type PageAsked,
  type ReadAhead,
} from '@qualy/ui-contract'
import { pageAt, sameFrames } from './placed-pages.ts'
import { redrawAsked } from './redraw.ts'
import { framesStillHere } from './revisit.ts'

// Going to a page first, and reading for it after (docs/adr/0012-rsc-data-mode.md).
//
// The pages a navigation leads to are few, and what they are made of stays the
// same for as long as a document is open: which page stands at an address, the
// parts it is put together from, the files their code comes in. All of that is
// fetched while the page on screen has nothing else to do. At the press the next
// one is put up from it, and the server is not asked for a page any more. What it
// shows it asks the api for itself - begun a moment earlier, as a pointer comes
// to rest on the link or a finger goes down on it, so that it is mostly there when
// the page is.
//
// Nothing depends on it. A page that is not held is asked of the server as ever,
// and what could not be fetched is fetched by the press.

/** asks the server something ahead of a press, and says nothing of what it is refused */
type Ask = (request: Request) => Promise<Response | undefined>
/**
 * Makes some reads, for whoever shows them to find; settled when they all have. The
 * code they are made by may still be on its way, and `code` is there when it is.
 */
type Read = (reads: readonly ReadAhead[], code: Promise<unknown>) => Promise<unknown>

/** begins to read an answer, so that the router finds it read (early-pages.ts) */
type Opened = (response: Response) => Response | undefined

let ask: Ask | undefined
let read: Read | undefined
let opened: Opened = (response) => response

/** how pages are asked for ahead: said once, by the application, where it can name the files of a page */
export const askPagesWith = (how: Ask | undefined): void => {
  ask = how
}

/** how the router's answers are read ahead of it: said by whoever answers it */
export const openPagesWith = (how: Opened): void => {
  opened = how
}

/** how what a page reads is read: said by whoever holds the page's cache, for as long as it is there */
export const readPagesWith = (how: Read): (() => void) => {
  read = how
  return () => {
    if (read === how) read = undefined
  }
}

interface Held {
  readonly page: PageAhead
  /** its code, once all its files are here and it has been run */
  code: Promise<unknown> | undefined
  /** the answer of the next press on it, read already */
  answer: Response | undefined
}

/**
 * How long what is held is taken to be what the reader may open. Asked again after
 * that, as they go on from one page to another; it costs an empty answer where
 * nothing about it has changed.
 */
const RENEWED_MS = 60_000

/**
 * How long a press may wait for what the page reads. The item pressed is marked at
 * once; within this a page that comes whole is seen as coming at once, and one
 * that was grey for a blink is seen as flickering.
 */
const WHOLE_WITHIN_MS = 100

const held = new Map<string, Held>()
let askedAt = 0

const nameOf = ({ pathname, framed }: PageAsked): string =>
  `${framed ? 'framed' : 'page'} ${pathname}`

/** a page as it would be asked for from here: with its frames where they are not around the reader */
const askedFor = (pathname: string): PageAsked => ({
  pathname,
  framed: !(sameFrames(window.location.pathname, pathname) || framesStillHere(pathname)),
})

/** what the server drew for one authorization is of no use under another */
const holdFor = (stamp: string): void => {
  for (const [name, { page }] of held) if (page.stamp !== stamp) held.delete(name)
}

/** lets go of every page held, as for another document */
export const letPagesGo = (): void => {
  held.clear()
  askedAt = 0
}

/** the files the browser has already, whoever asked for them */
const fetched = new Set<string>()
const isHere = (file: string): boolean =>
  fetched.has(file) ||
  performance.getEntriesByName(new URL(file, window.location.href).href, 'resource').length > 0

/**
 * Fetches files and does not run them. Asked for as modules, one that did not come
 * would be taken for a page that cannot go on (release.ts), and the reader stopped
 * in what they were doing for the sake of a page they never opened.
 */
const fetchFiles = async (files: readonly string[], signal: AbortSignal): Promise<void> => {
  await Promise.all(
    files.map(async (file) => {
      if (isHere(file)) return
      const response = await fetch(file, { priority: 'low', signal })
      if (!response.ok) throw new Error(`could not fetch ${file}: ${String(response.status)}`)
      await response.arrayBuffer()
      fetched.add(file)
    }),
  )
}

/** runs code whose files are here, so that a press does not wait for it */
const run = (files: readonly string[]): Promise<unknown> =>
  Promise.all(files.map((file) => import(/* @vite-ignore */ file)))

/**
 * Fetches the pages at some addresses, those not held yet, and then their code,
 * one page after another. Answers with what the reader may do now, in a word,
 * where the server was asked.
 */
export const fetchPagesAhead = async (
  addresses: readonly string[],
  /** settled when nothing else is going on */
  quiet: () => Promise<void>,
  signal: AbortSignal,
): Promise<string | undefined> => {
  if (ask === undefined) return undefined
  await quiet()
  const places = addresses
    .filter((address) => pageAt(address) !== undefined)
    .map(askedFor)
    .slice(0, PAGES_AHEAD_MAX)
  const missing = places.filter((place) => !held.has(nameOf(place)))
  let stamp: string | undefined
  if (missing.length > 0 || Date.now() - askedAt > RENEWED_MS) {
    const known = missing.length > 0 ? undefined : held.get(nameOf(places[0]!))?.page.stamp
    const href = pagesAheadHref(missing.length > 0 ? missing : places, known)
    const response = await ask(new Request(new URL(href, window.location.href), { signal }))
    if (response === undefined) return undefined
    askedAt = Date.now()
    stamp = known
    if (response.status === 200) {
      for (const line of (await response.text()).split('\n')) {
        if (line === '') continue
        const page = JSON.parse(line) as PageAhead
        if (page.stamp !== stamp) holdFor((stamp = page.stamp))
        held.set(nameOf(page), { page, code: undefined, answer: undefined })
      }
    }
  }
  for (const place of places) {
    const one = held.get(nameOf(place))
    if (one === undefined || one.code !== undefined || one.page.code.named.length === 0) continue
    await quiet()
    await fetchFiles(one.page.code.files, signal)
    await quiet()
    const code = run(one.page.code.named)
    one.code = code
    // What is wrong with it is said when somebody opens the page it is of, and to
    // nobody before: it is not here, then, as far as a press is concerned.
    await code.catch(() => {
      one.code = undefined
    })
  }
  return stamp
}

/** the page as the router would have been answered, once for each time it is put up */
const answerOf = (one: Held): Response | undefined =>
  opened(new Response(one.page.flight, { headers: { 'content-type': 'text/x-component' } }))

/** reads what a page is going to show; settled when that is there */
const begin = async (one: Held, to: URL): Promise<void> => {
  // an address that says more than its page does has other things read, by the page
  const plain = [...to.searchParams.keys()].every((name) => name === '_routes')
  if (plain) await read?.(one.page.reads, one.code ?? Promise.resolve())
}

/**
 * Somebody is about to press a link, or just has: true where its page is held, and
 * all of it is on its way.
 */
export const aboutToOpen = (to: URL, pressed: boolean): boolean => {
  const one = held.get(nameOf(askedFor(to.pathname)))
  if (one === undefined) return false
  begin(one, to).catch(() => {})
  // Read by the time the press is made, the page is put up in one go with it. The
  // router says that it is on its way, then that it is there, and with anything to
  // wait for in between the frames and the page being left are drawn for each. Not
  // before its code is here, though, unless it was pressed: reading it asks for that.
  if (pressed || one.code !== undefined) one.answer ??= answerOf(one)
  return true
}

/**
 * What the router asks the server for, answered from what is held: a page on its
 * own, or a whole document where nothing is said of its parts. Not where somebody
 * asked for what is open to be drawn again.
 */
export const answeredAhead = async (request: Request): Promise<Response | undefined> => {
  if (request.method !== 'GET' || redrawAsked()) return undefined
  const url = new URL(request.url)
  const pathname = url.pathname.replace(/\.rsc$/, '')
  const routes = url.searchParams.get('_routes')
  if (routes !== null && (!routes.startsWith('page:') || routes.includes(','))) return undefined
  const one = held.get(nameOf({ pathname, framed: routes === null }))
  if (one === undefined) return undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    begin(one, url).catch(() => {}),
    new Promise<void>((over) => {
      timer = setTimeout(over, WHOLE_WITHIN_MS)
    }),
  ])
  clearTimeout(timer)
  const answer = one.answer ?? answerOf(one)
  one.answer = undefined
  return answer
}
