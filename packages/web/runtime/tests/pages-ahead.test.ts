import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pagesAskedOf, type PageAhead, type ReadAhead } from '@qualy/ui-contract'
import type { ClientLoaderFunctionArgs } from 'react-router'
import type { Manifest } from '../src/runtime-context.tsx'
import { askEarly, withEarlyPages } from '../src/routing/early-pages.ts'
import {
  askPagesWith,
  fetchPagesAhead,
  letPagesGo,
  readPagesWith,
} from '../src/routing/pages-ahead.ts'
import { placePages } from '../src/routing/placed-pages.ts'
import { asRedraw } from '../src/routing/redraw.ts'
import { revisiting } from '../src/routing/revisit.ts'

// The pages a navigation leads to, held for the press: put up from what is here
// without the server being asked, their reads begun a moment before, and nobody
// stopped by any of it going wrong.

const ORIGIN = 'http://localhost'
const page = (id: string, path: string, layout: string) => ({ id, path, layout })
const manifest: Manifest = {
  viewer: 'authenticated',
  pages: [
    page('rounds/desk', '/rounds/:roundId', 'round/v1'),
    page('rounds/claims', '/rounds/:roundId/claims', 'round/v1'),
    page('account/home', '/account', 'account/v1'),
  ],
  layouts: [{ contract: 'round/v1' }, { contract: 'account/v1' }],
  slots: {},
  collections: {},
  context: {},
}
const DESK = '/rounds/a'
const CLAIMS = '/rounds/a/claims'
const flightOf = (pathname: string, id?: string) =>
  `${ORIGIN}${pathname}.rsc${id === undefined ? '' : `?_routes=${encodeURIComponent(`page:${id}`)}`}`

const reads: readonly ReadAhead[] = [{ key: ['rounds', 'listClaims', { params: { id: 'a' } }] }]
const drawn = (pathname: string, over: Partial<PageAhead> = {}): PageAhead => ({
  pathname,
  framed: false,
  stamp: 'as-now',
  flight: `the page of ${pathname}`,
  reads,
  code: { named: [], files: [] },
  ...over,
})

/** the server, answering with what it has for each address, and a line for each */
const server = (has: (pathname: string) => PageAhead | undefined = drawn) => {
  const asked: ReturnType<typeof pagesAskedOf>[] = []
  let answer: 'pages' | 'nothing new' | 'refused' = 'pages'
  askPagesWith(async (request) => {
    const what = pagesAskedOf(new URL(request.url).searchParams)
    asked.push(what)
    if (answer === 'refused') return undefined
    if (answer === 'nothing new') return new Response(null, { status: 204 })
    const lines = (what?.pages ?? []).flatMap(({ pathname, framed }) => {
      const one = has(pathname)
      return one === undefined ? [] : [JSON.stringify({ ...one, framed })]
    })
    return new Response(lines.join('\n'))
  })
  return { asked, now: (what: typeof answer) => void (answer = what) }
}

const router = () => {
  const ahead = vi.fn(async (_request: Request) => new Response('drawn for the press'))
  const fetch = vi.fn(async (_request: Request) => new Response('drawn now'))
  const decode = vi.fn((stream: ReadableStream) => new Response(stream).text())
  const handed = withEarlyPages({ ahead, fetch, decode })
  const open = async (href: string) => {
    const response = await handed.fetch(new Request(href))
    return handed.decode(response.body!)
  }
  return { ahead, fetch, decode, open }
}

const quietly = () => Promise.resolve()
const given = () => new AbortController().signal

let hours = 0
let stop: () => void
let read = vi.fn(async (_reads: readonly ReadAhead[]) => {})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  hours += 1
  vi.setSystemTime(Date.now() + hours * 3_600_000)
  vi.stubGlobal('window', { location: new URL(DESK, ORIGIN) })
  placePages(manifest)
  letPagesGo()
  read = vi.fn(async () => {})
  stop = readPagesWith(read)
})
afterEach(() => {
  stop()
  askPagesWith(undefined)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a page that is held', () => {
  it('is put up at the press without the server being asked, as often as it is opened', async () => {
    const { asked } = server()
    const { ahead, fetch, open } = router()
    await fetchPagesAhead([CLAIMS, '/account', '/nowhere'], quietly, given())
    // the frames of the one are around the reader, and those of the other are not
    expect(asked).toEqual([
      {
        pages: [
          { pathname: CLAIMS, framed: false },
          { pathname: '/account', framed: true },
        ],
        held: undefined,
      },
    ])
    for (let time = 0; time < 2; time += 1) {
      askEarly(CLAIMS, true)
      expect(await open(flightOf(CLAIMS, 'rounds/claims'))).toBe(`the page of ${CLAIMS}`)
    }
    expect(await open(flightOf('/account'))).toBe('the page of /account')
    expect(ahead).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('has its reads begun by whoever is about to open it, and again by the press', async () => {
    server()
    const { open } = router()
    await fetchPagesAhead([CLAIMS], quietly, given())
    expect(read).not.toHaveBeenCalled()
    askEarly(CLAIMS, false)
    expect(read.mock.calls.map(([what]) => what)).toEqual([reads])
    await open(flightOf(CLAIMS, 'rounds/claims'))
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('reads for itself where its address says more than the page does', async () => {
    server()
    const { fetch, open } = router()
    await fetchPagesAhead([CLAIMS], quietly, given())
    askEarly(`${CLAIMS}?view=mine`, true)
    const href = `${ORIGIN}${CLAIMS}.rsc?view=mine&_routes=page%3Arounds%2Fclaims`
    expect(await open(href)).toBe(`the page of ${CLAIMS}`)
    expect(read).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('waits for what it reads only so long that nobody notices', async () => {
    server()
    const { open } = router()
    await fetchPagesAhead([CLAIMS], quietly, given())
    let answered = () => {}
    read.mockImplementation(() => new Promise<void>((resolve) => (answered = resolve)))
    const began = performance.now()
    const whole = open(flightOf(CLAIMS, 'rounds/claims'))
    setTimeout(() => answered(), 20)
    await whole
    expect(performance.now() - began).toBeLessThan(80)
    // and one that takes long, or fails, does not keep the page
    const late = performance.now()
    read.mockImplementation(() => new Promise<void>(() => {}))
    expect(await open(flightOf(CLAIMS, 'rounds/claims'))).toBe(`the page of ${CLAIMS}`)
    expect(performance.now() - late).toBeLessThan(400)
    read.mockImplementation(() => Promise.reject(new Error('lost')))
    expect(await open(flightOf(CLAIMS, 'rounds/claims'))).toBe(`the page of ${CLAIMS}`)
  })

  it('is asked of the server where somebody has it drawn again', async () => {
    server()
    const { fetch, open } = router()
    await fetchPagesAhead([CLAIMS], quietly, given())
    await asRedraw(async () => {
      expect(await open(flightOf(CLAIMS, 'rounds/claims'))).toBe('drawn now')
    })
    expect(fetch).toHaveBeenCalledOnce()
    // nor is it what the frames themselves are drawn from
    expect(await open(`${ORIGIN}${CLAIMS}.rsc?_routes=layout%3Around%2Fv1`)).toBe('drawn now')
  })

  it('is asked for of the server like any other until it is here', async () => {
    const { now } = server()
    now('refused')
    const { ahead, open } = router()
    expect(await fetchPagesAhead([CLAIMS], quietly, given())).toBeUndefined()
    askEarly(CLAIMS, true)
    expect(ahead).toHaveBeenCalledOnce()
    expect(await open(flightOf(CLAIMS, 'rounds/claims'))).toBe('drawn for the press')
  })

  it('is not asked for at all where nobody can name its files', async () => {
    askPagesWith(undefined)
    expect(await fetchPagesAhead([CLAIMS], quietly, given())).toBeUndefined()
  })
})

describe('what the reader may open', () => {
  it('is asked about again after a while, at the price of an empty answer', async () => {
    const { asked, now } = server()
    expect(await fetchPagesAhead([DESK, CLAIMS], quietly, given())).toBe('as-now')
    // held, and just asked about
    expect(await fetchPagesAhead([DESK, CLAIMS], quietly, given())).toBeUndefined()
    expect(asked).toHaveLength(1)
    vi.setSystemTime(Date.now() + 61_000)
    now('nothing new')
    expect(await fetchPagesAhead([DESK, CLAIMS], quietly, given())).toBe('as-now')
    expect(asked[1]?.held).toBe('as-now')
    const { open } = router()
    expect(await open(flightOf(CLAIMS, 'rounds/claims'))).toBe(`the page of ${CLAIMS}`)
  })

  it('takes away what was drawn for what they could do before', async () => {
    let stamp = 'as-now'
    server((pathname) =>
      stamp === 'less' && pathname === CLAIMS ? undefined : drawn(pathname, { stamp }),
    )
    await fetchPagesAhead([DESK, CLAIMS], quietly, given())
    vi.setSystemTime(Date.now() + 61_000)
    stamp = 'less'
    expect(await fetchPagesAhead([DESK, CLAIMS], quietly, given())).toBe('less')
    const { fetch, open } = router()
    expect(await open(flightOf(CLAIMS, 'rounds/claims'))).toBe('drawn now')
    expect(fetch).toHaveBeenCalledOnce()
  })
})

describe('the code of a page', () => {
  const FILES = ['/assets/claims.js', '/assets/table.js', '/assets/claims.css']
  const withCode = (pathname: string) => drawn(pathname, { code: { named: [], files: FILES } })
  const named = (pathname: string) =>
    drawn(pathname, {
      // a module that is there to be run
      code: { named: ['data:text/javascript,globalThis.ran=(globalThis.ran??0)+1'], files: FILES },
    })
  beforeEach(() => {
    vi.stubGlobal('performance', Object.assign(performance, { getEntriesByName: () => [] }))
    delete (globalThis as { ran?: number }).ran
  })

  it('is fetched as files, once each, and run when all of it is here', async () => {
    server(named)
    const got = vi.fn(async (_file: string) => new Response('code'))
    vi.stubGlobal('fetch', got)
    await fetchPagesAhead([DESK, CLAIMS], quietly, given())
    expect(got.mock.calls.map(([file]) => file)).toEqual(FILES)
    expect((globalThis as { ran?: number }).ran).toBe(1)
    // read ahead of the press then, by a pointer that only rests on the link
    const { decode } = router()
    askEarly(CLAIMS, false)
    expect(decode).toHaveBeenCalledOnce()
  })

  it('is left alone where a file does not come, and the page is not read before it is pressed', async () => {
    server(named)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('offline'))),
    )
    // on addresses of their own: what was fetched once is not fetched again
    FILES.splice(0, FILES.length, '/assets/other.js')
    await expect(fetchPagesAhead([CLAIMS], quietly, given())).rejects.toThrow('offline')
    expect((globalThis as { ran?: number }).ran).toBeUndefined()
    const { decode, open } = router()
    askEarly(CLAIMS, false)
    expect(decode).not.toHaveBeenCalled()
    askEarly(CLAIMS, true)
    expect(decode).toHaveBeenCalledOnce()
    expect(await open(flightOf(CLAIMS, 'rounds/claims'))).toBe(`the page of ${CLAIMS}`)
    expect(decode).toHaveBeenCalledOnce()
  })

  it('is not asked for where the page has none to name', async () => {
    server(withCode)
    const got = vi.fn(async () => new Response('code'))
    vi.stubGlobal('fetch', got)
    await fetchPagesAhead([CLAIMS], quietly, given())
    expect(got).not.toHaveBeenCalled()
  })
})

describe('a page the reader was at a moment ago', () => {
  it('is shown from what is here, and nothing is read ahead for it', async () => {
    server()
    const { ahead } = router()
    await fetchPagesAhead([DESK, CLAIMS], quietly, given())
    await revisiting({
      request: new Request(new URL(CLAIMS, ORIGIN)),
      serverLoader: async () => null,
    } as unknown as ClientLoaderFunctionArgs)
    ;(window as { location: unknown }).location = new URL(CLAIMS, ORIGIN)
    askEarly(DESK, true)
    expect(read).not.toHaveBeenCalled()
    expect(ahead).not.toHaveBeenCalled()
  })
})
