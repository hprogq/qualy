import { Suspense, type ReactElement, type ReactNode } from 'react'
import { Exit } from 'effect'
import { describe, expect, it } from 'vitest'
import { ComingPage } from '@qualy/web-runtime/coming-page'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { firstScreen } from '../src/first-screen.tsx'
import { frameAnswers, HTML_WAIT_MS } from '../src/queries.ts'
import { withRenderRequest, type RenderRequest } from '../src/request.ts'

// When a page comes whole, and when its outline stands in for it.
//
// A page is waited for as long as what the reader was looking at can stay; its
// outline is only ever drawn for one that takes longer. What stands around a
// page shares that wait and never makes it longer.

const request = (address: string, renderedAt = Date.now()): RenderRequest => ({
  url: new URL(`http://localhost${address}`),
  locale: 'en-US',
  renderedAt,
  release: { releaseId: 'release-a', clientProtocol: 5 },
  nonce: 'request-nonce',
  cookie: undefined,
  apiOrigin: 'http://localhost',
  signal: new AbortController().signal,
  surfaces: {
    pageComponents: {},
    layoutComponents: {},
    layoutSlots: {},
    loginComponents: {},
    slotComponents: {},
  },
})
const DOCUMENT = '/home'
const ALONE = '/home.rsc?_routes=page%3Aprobe%2Fhome'

const after = <A,>(ms: number, value: A): Promise<Exit.Exit<A>> =>
  new Promise((resolve) => setTimeout(() => resolve(Exit.succeed(value)), ms))
const page = <main>the page</main>
const outline = <div>its outline</div>

/** the page of an address, whose one read answers so long after it was asked for */
const drawn = (address: string, ms: number) =>
  withRenderRequest(request(address), () =>
    firstScreen(outline, async () => ({
      page,
      reads: [{ key: ['read'], exit: after(ms, 'told') }],
    })),
  ) as Promise<ReactElement<Record<string, unknown>>>

describe('the first screen of a page', () => {
  it.each([DOCUMENT, ALONE])('comes whole where its reads answer in time: %s', async (address) => {
    const whole = await drawn(address, 60)
    expect(whole.type).toBe(QueryHydration)
    expect(whole.props['children']).toBe(page)
    const { queries } = whole.props['state'] as { queries: readonly { queryKey: unknown }[] }
    expect(queries.map(({ queryKey }) => queryKey)).toEqual([['read']])
    expect(whole.props['coming']).toEqual([])
  })

  it('has its outline stand in for it in a document, and follows down the same response', async () => {
    const late = await drawn(DOCUMENT, HTML_WAIT_MS + 150)
    expect(late.type).toBe(Suspense)
    expect(late.props['fallback']).toBe(outline)
    const Following = (late.props['children'] as ReactElement).type as () => Promise<ReactElement>
    expect((await Following()).type).toBe(QueryHydration)
  })

  it('is taken in as it lands where the frames around it stand', async () => {
    const late = await drawn(ALONE, HTML_WAIT_MS + 150)
    expect(late.type).toBe(ComingPage)
    expect(late.props['outline']).toBe(outline)
    const whole = (await (late.props['page'] as Promise<ReactNode>)) as ReactElement
    expect(whole.type).toBe(QueryHydration)
  })

  it('is there at once where there is nothing to read', async () => {
    const began = Date.now()
    const bare = await withRenderRequest(request(DOCUMENT), () =>
      firstScreen(outline, async () => ({ page })),
    )
    expect(bare).toBe(page)
    expect(Date.now() - began).toBeLessThan(100)
  })
})

describe('what stands around a page', () => {
  it('is held where it is known when the html goes, and follows where it is not', async () => {
    const { hydration, coming } = await withRenderRequest(request(DOCUMENT), () =>
      frameAnswers([
        { key: ['known'], exit: after(20, 1) },
        { key: ['late'], exit: after(HTML_WAIT_MS + 100, 2) },
      ]),
    )
    expect(hydration.queries.map(({ queryKey }) => queryKey)).toEqual([['known']])
    expect(coming.map(({ queryKey }) => queryKey)).toEqual([['late']])
    expect(await coming[0]!.arrival).toEqual({ kind: 'answer', value: 2 })
  })

  it('does not have the wait all over again for having been asked for late', async () => {
    const began = Date.now()
    const { coming } = await withRenderRequest(request(DOCUMENT, began - HTML_WAIT_MS), () =>
      frameAnswers([{ key: ['late'], exit: after(80, 2) }]),
    )
    expect(coming).toHaveLength(1)
    expect(Date.now() - began).toBeLessThan(60)
    await coming[0]!.arrival
  })
})
