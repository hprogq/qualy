import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientLoaderFunctionArgs, ShouldRevalidateFunctionArgs } from 'react-router'
import type { Manifest } from '../src/runtime-context.tsx'
import { askEarly, withEarlyPages } from '../src/routing/early-pages.ts'
import { pageAt, placePages, sameFrames } from '../src/routing/placed-pages.ts'
import { asRedraw } from '../src/routing/redraw.ts'
import { frameRevalidation, pageRevalidation } from '../src/routing/revalidation.ts'
import { pageShown, revisiting, stillHere } from '../src/routing/revisit.ts'

// What going from one page to another costs: the frames that stand as they
// are, the page that is still here, and the page asked for before the press.

const ORIGIN = 'http://localhost'
const page = (id: string, path: string, layout: string) => ({ id, path, layout })
const manifest: Manifest = {
  viewer: 'authenticated',
  pages: [
    page('rounds/list', '/rounds', 'app/v1'),
    page('rounds/desk', '/rounds/:roundId', 'round/v1'),
    page('rounds/claims', '/rounds/:roundId/claims', 'round/v1'),
    page('rounds/one', '/rounds/:roundId/claims/:claimId', 'round/v1'),
    page('people/one', '/people/:personId', 'person/v1'),
    page('ghost/page', '/ghost', 'ghost/v1'),
  ],
  layouts: [{ contract: 'app/v1' }, { contract: 'round/v1' }, { contract: 'person/v1' }],
  slots: {},
  collections: {},
  context: {},
}

/** the window has that address, whatever is on screen */
const addressIs = (path: string) => {
  ;(window as { location: unknown }).location = new URL(path, ORIGIN)
}
const standAt = (path: string) => {
  addressIs(path)
  pageShown(new URL(path, ORIGIN).pathname)
}

let hours = 0
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // what one case left behind is long gone for the next
  hours += 1
  vi.setSystemTime(Date.now() + hours * 3_600_000)
  vi.stubGlobal('window', { location: new URL('/rounds/a', ORIGIN) })
  standAt('/rounds/a')
  placePages(manifest)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the frames around a page', () => {
  it('are the same for every page of one round, whatever else a page is about', () => {
    expect(sameFrames('/rounds/a', '/rounds/a/claims')).toBe(true)
    expect(sameFrames('/rounds/a/claims/1', '/rounds/a/claims/2')).toBe(true)
    expect(sameFrames('/rounds/a', '/rounds/b')).toBe(false)
    expect(sameFrames('/rounds/a/claims/1', '/rounds/b/claims/1')).toBe(false)
  })

  it('are others for a page of another layout, and for an address that is no page here', () => {
    expect(sameFrames('/rounds', '/rounds/a')).toBe(false)
    expect(sameFrames('/rounds/a', '/people/a')).toBe(false)
    expect(sameFrames('/rounds/a', '/nowhere')).toBe(false)
    // a page whose layout nobody provides is no page
    expect(pageAt('/ghost')).toBeUndefined()
  })

  const going = (from: string, to: string, formMethod?: string) =>
    ({
      currentUrl: new URL(from, ORIGIN),
      nextUrl: new URL(to, ORIGIN),
      currentParams: {},
      nextParams: {},
      defaultShouldRevalidate: true,
      ...(formMethod === undefined ? {} : { formMethod }),
    }) as unknown as ShouldRevalidateFunctionArgs

  it('are drawn again only where the reader leaves them', () => {
    expect(frameRevalidation(going('/rounds/a', '/rounds/a/claims'))).toBe(false)
    expect(frameRevalidation(going('/rounds/a', '/rounds/b'))).toBe(true)
    expect(frameRevalidation(going('/rounds/a', '/rounds/a?tab=x'))).toBe(false)
    expect(frameRevalidation(going('/rounds/a', '/rounds/a/claims', 'POST'))).toBe(true)
    // the page itself is somewhere else and is drawn
    expect(pageRevalidation(going('/rounds/a', '/rounds/a/claims'))).toBe(true)
  })

  it('stand with the page while a drawer opens and closes over it, which is a step to the same address', async () => {
    const same = going('/rounds/a', '/rounds/a')
    expect([frameRevalidation(same), pageRevalidation(same)]).toEqual([false, false])
    // unless it is the page itself that is asked for anew
    const seen: boolean[] = []
    await asRedraw(() => {
      seen.push(frameRevalidation(same), pageRevalidation(same))
    })
    expect(seen).toEqual([true, true])
    await expect(asRedraw(() => Promise.reject(new Error('lost')))).rejects.toThrow('lost')
    expect(pageRevalidation(same)).toBe(false)
  })
})

describe('a page the reader comes back to', () => {
  const open = async (path: string) => {
    const serverLoader = vi.fn(async () => null)
    await revisiting({
      request: new Request(new URL(path, ORIGIN)),
      serverLoader,
    } as unknown as ClientLoaderFunctionArgs)
    standAt(path)
    return serverLoader.mock.calls.length
  }

  it('is shown from what is here, and asked of the server where it is not', async () => {
    expect(await open('/rounds/a/claims')).toBe(1)
    expect(await open('/rounds/a')).toBe(0)
    expect(await open('/rounds/a/claims')).toBe(0)
    // the same page of another round is another page
    expect(await open('/rounds/b/claims')).toBe(1)
    expect(await open('/rounds/a/claims')).toBe(1)
  })

  // the window has the address of the page gone back to before that page is here
  it('is shown from what is here when the browser’s own key leads to it', async () => {
    expect(await open('/rounds/a/claims')).toBe(1)
    addressIs('/rounds/a')
    expect(await open('/rounds/a')).toBe(0)
    // and so is the one that was left by it
    addressIs('/rounds/a/claims')
    expect(await open('/rounds/a/claims')).toBe(0)
  })

  it('is asked for again when it was left long ago, or is to be drawn anew', async () => {
    await open('/rounds/a/claims')
    await open('/rounds/a')
    expect(stillHere('/rounds/a/claims')).toBe(true)
    vi.setSystemTime(Date.now() + 5 * 60_000)
    expect(stillHere('/rounds/a/claims')).toBe(false)
    expect(await open('/rounds/a/claims')).toBe(1)
    expect(await open('/rounds/a/claims')).toBe(1)
  })
})

describe('a page asked for before the press', () => {
  const pages = (answer: () => Response | undefined = () => new Response('drawn')) => {
    const ahead = vi.fn(async (_request: Request) => answer())
    const fetch = vi.fn(async (_request: Request) => new Response('asked now'))
    const decode = vi.fn((stream: ReadableStream) => new Response(stream).text())
    return { ahead, fetch, decode, handed: withEarlyPages({ ahead, fetch, decode }) }
  }
  const CLAIMS = `${ORIGIN}/rounds/a/claims.rsc?_routes=page%3Arounds%2Fclaims`

  it('is handed to the router as it asks, already read', async () => {
    const { ahead, fetch, decode, handed } = pages()
    askEarly('/rounds/a/claims', true)
    askEarly('/rounds/a/claims', true)
    expect(ahead.mock.calls.map(([request]) => request.url)).toEqual([CLAIMS])
    const response = await handed.fetch(new Request(CLAIMS))
    expect(await handed.decode(response.body!)).toBe('drawn')
    expect(decode).toHaveBeenCalledOnce()
    expect(fetch).not.toHaveBeenCalled()
    // it is used once; the next press asks for itself
    await handed.fetch(new Request(CLAIMS))
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('is only read once it is pressed, for reading it asks for its code', async () => {
    const { ahead, fetch, decode, handed } = pages()
    // a pointer came to rest on the link
    askEarly('/rounds/a/claims', false)
    await Promise.resolve()
    expect(ahead).toHaveBeenCalledOnce()
    expect(decode).not.toHaveBeenCalled()
    askEarly('/rounds/a/claims', true)
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce())
    const response = await handed.fetch(new Request(CLAIMS))
    expect(await handed.decode(response.body!)).toBe('drawn')
    expect(decode).toHaveBeenCalledOnce()
    expect(ahead).toHaveBeenCalledOnce()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('is found again where the browser makes another object of its body each time', async () => {
    // as WebKit does, once the garbage it was among is cleared away
    const forgetful = () => {
      const response = new Response('drawn')
      let read = false
      Object.defineProperty(response, 'body', {
        configurable: true,
        get: () => {
          const first = !read
          read = true
          return new Response(first ? 'drawn' : '').body
        },
      })
      return response
    }
    const { decode, handed } = pages(forgetful)
    askEarly('/rounds/a/claims', true)
    const response = await handed.fetch(new Request(CLAIMS))
    expect(await handed.decode(response.body!)).toBe('drawn')
    expect(decode).toHaveBeenCalledOnce()
  })

  it('is asked for whole where it stands in other frames, with its query as it is', () => {
    const { ahead } = pages()
    askEarly('/rounds/b?tab=x#part', true)
    expect(ahead.mock.calls[0]![0].url).toBe(`${ORIGIN}/rounds/b.rsc?tab=x`)
  })

  it('is not asked for where there is nothing to open, or it is here already', async () => {
    const { ahead } = pages()
    for (const href of ['/rounds/a#part', '/nowhere', 'https://elsewhere.example/rounds/b'])
      askEarly(href, true)
    await revisiting({
      request: new Request(new URL('/rounds/a/claims', ORIGIN)),
      serverLoader: async () => null,
    } as unknown as ClientLoaderFunctionArgs)
    standAt('/rounds/a/claims')
    askEarly('/rounds/a', true)
    expect(ahead).not.toHaveBeenCalled()
  })

  it('leaves the asking to the press where it was refused, or waited too long', async () => {
    const refused = pages(() => undefined)
    askEarly('/rounds/a/claims', true)
    expect(await (await refused.handed.fetch(new Request(CLAIMS))).text()).toBe('asked now')
    const old = pages()
    askEarly('/rounds/a/claims', true)
    vi.setSystemTime(Date.now() + 20_000)
    expect(await (await old.handed.fetch(new Request(CLAIMS))).text()).toBe('asked now')
  })
})
