import { describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactElement } from 'react'
import { matchRoutes, RouterContextProvider, type RouteObject } from 'react-router'
import type { Manifest } from '@qualy/web-runtime'
import { serverQueries } from '../src/queries.ts'
import { PageBox } from '@qualy/web-runtime/page-box'
import { serverRoutes, type RouteFrames } from '../src/routes.tsx'
import { withRenderRequest, type RenderRequest } from '../src/request.ts'

// the browser's: to the server it is a reference, and nothing of it runs there
vi.mock('@qualy/web-runtime/page-box', () => ({ PageBox: () => null }))

const Frame = () => null
const frames: RouteFrames = {
  Html: Frame,
  Document: Frame,
  DocumentError: () => null,
  PageError: () => null,
  LayoutError: () => null,
  Surface: Frame,
  Missing: Frame,
  NotFound: Frame,
  Nowhere: () => null,
  Empty: Frame,
}
const page = (id: string, path: string, layout = 'shell/v1') => ({ id, path, layout })
const pages = [page('probe/home', '/home'), page('auth/login', '/login', 'blank/v1')]
const manifest = (
  entries: Manifest['pages'] = pages,
  layouts = ['shell/v1', 'blank/v1'],
  viewer: Manifest['viewer'] = 'authenticated',
): Manifest => ({
  viewer,
  pages: entries,
  layouts: layouts.map((contract) => ({ contract })),
  slots: {},
  collections: {},
  context: {},
})
const routes = (shown = manifest(), homePath?: string) =>
  serverRoutes({
    manifest: shown,
    frames,
    ...(homePath === undefined ? {} : { homePath }),
    signInPage: 'auth/login',
  })
type Route = ReturnType<typeof routes>[number]
const childrenOf = (route: Route) => ('children' in route ? (route.children ?? []) : [])
const draw = (component: unknown, props: Record<string, unknown> = {}) =>
  (component as (props: Record<string, unknown>) => ReactElement)(props)
const all = (tree: readonly Route[]): Route[] =>
  tree.flatMap((route) => [route, ...all('children' in route ? (route.children ?? []) : [])])
// Matching uses only id, path and nesting. Components may be async in RSC.
const match = (tree: ReturnType<typeof routes>, address: string) =>
  matchRoutes(tree as unknown as RouteObject[], address)!
const last = (tree: ReturnType<typeof routes>, address: string) =>
  all(tree).find((route) => route.id === match(tree, address).at(-1)?.route.id)!
const redirectTo = async (tree: ReturnType<typeof routes>, address: string) => {
  const loader = last(tree, address).loader
  if (typeof loader !== 'function') throw new Error('Expected a redirect loader')
  const response = (await loader({
    request: new Request(`http://localhost${address}`),
    url: new URL(`http://localhost${address}`),
    pattern: '*',
    params: {},
    context: new RouterContextProvider(),
  })) as Response
  return response.headers.get('location')
}

describe('server-owned plugin route assembly', () => {
  it('groups pages under their declared layout and names routes by surface identity', () => {
    const tree = routes()
    expect(
      childrenOf(tree[0]!).map((route) => [route.id, childrenOf(route).map((child) => child.path)]),
    ).toEqual([
      ['layout:shell/v1', ['/home', undefined, '*']],
      ['layout:blank/v1', ['/login']],
    ])
    expect(last(tree, '/home').id).toBe('page:probe/home')
  })

  it('drops pages whose layout has no provider and never chooses them as home', async () => {
    const tree = routes(manifest([page('ghost/page', '/ghost', 'ghost/v1'), ...pages]), '/ghost')
    expect(all(tree).some((route) => route.path === '/ghost')).toBe(false)
    expect(await redirectTo(tree, '/')).toBe('/home')
  })

  it('places an unknown address under the selected home shell', () => {
    const tree = routes(manifest([pages[1]!, pages[0]!]), '/home')
    expect(match(tree, '/not-here').map(({ route }) => route.id)).toEqual([
      'qualy:document',
      'layout:shell/v1',
      'qualy:unplaced',
    ])
  })

  it('keeps real pages and parameterized pages ahead of the fallback', () => {
    const tree = routes(manifest([...pages, page('probe/record', '/records/:id')]))
    for (const address of ['/home', '/login', '/records/123'])
      expect(last(tree, address).id).toMatch(/^page:/)
    expect(match(tree, '/records/123').at(-1)?.params).toEqual({ id: '123' })
  })

  it('sends an unknown anonymous address to sign-in with its original query', async () => {
    const tree = routes(manifest([pages[1]!], ['blank/v1'], 'anonymous'))
    for (const address of ['/home?tab=one', '/not-here']) {
      const redirect = new URL((await redirectTo(tree, address))!, 'http://localhost')
      expect(redirect.pathname).toBe('/login')
      expect(redirect.searchParams.get('next')).toBe(address)
    }
  })

  it.each(['authenticated', 'anonymous'] as const)(
    'keeps a not-found component for %s when there is no sign-in target',
    (viewer) => {
      const tree = routes(manifest([pages[0]!], ['shell/v1'], viewer))
      const element = draw(last(tree, '/nope').Component)
      expect(element.type).toBe(frames.NotFound)
    },
  )

  it('uses a standalone fallback when no visible layout exists', () => {
    const tree = routes(manifest([page('ghost/page', '/ghost', 'ghost/v1')], []))
    const element = draw(last(tree, '/ghost').Component) as ReactElement<{ standalone: boolean }>
    expect(element.type).toBe(frames.NotFound)
    expect(element.props.standalone).toBe(true)
  })

  it('still answers the origin and unknown addresses with an empty manifest', () => {
    const tree = routes(manifest([], []))
    expect(last(tree, '/').Component).toBe(frames.Empty)
    expect(last(tree, '/anything').Component).toBeTypeOf('function')
  })

  const statusOf = async (tree: ReturnType<typeof routes>, address: string) => {
    const loader = last(tree, address).loader
    if (typeof loader !== 'function') return 200
    const answer = (await loader({
      request: new Request(`http://localhost${address}`),
      url: new URL(`http://localhost${address}`),
      pattern: '*',
      params: {},
      context: new RouterContextProvider(),
    })) as { init?: { status?: number } } | null
    return answer?.init?.status ?? 200
  }

  it('leaves a page at the origin where it is, and finds nothing else at the way in', async () => {
    const doorway = page('auth/institutions', '/', 'blank/v1')
    const tree = routes({
      ...manifest([doorway], ['blank/v1'], 'anonymous'),
      elsewhere: { kind: 'entrance' },
    })
    expect(last(tree, '/').id).toBe('page:auth/institutions')
    expect(await statusOf(tree, '/')).toBe(200)
    const element = draw(last(tree, '/login').Component) as ReactElement<{ homePath?: string }>
    expect([element.type, element.props.homePath]).toEqual([frames.NotFound, '/'])
    expect(await statusOf(tree, '/login')).toBe(404)
  })

  it('answers every address of an institution that is not there with the way to the others', async () => {
    const entrance = 'https://qualy.example.edu'
    const tree = routes({
      ...manifest([], [], 'anonymous'),
      elsewhere: { kind: 'nowhere', entrance },
    })
    for (const address of ['/', '/login', '/assessment/batches/1']) {
      const element = draw(last(tree, address).Component) as ReactElement<{ entrance?: string }>
      expect([element.type, element.props.entrance]).toEqual([frames.Nowhere, entrance])
      expect(await statusOf(tree, address)).toBe(404)
    }
  })

  it.each(['/home', '/removed'])(
    'redirects the origin to a real home for preferred path %s',
    async (home) => {
      expect(await redirectTo(routes(manifest(), home), '/')).toBe('/home')
    },
  )

  it('defines exactly one origin and fallback for every layout combination', () => {
    const tree = all(routes())
    expect(tree.filter((route) => 'index' in route && route.index)).toHaveLength(1)
    expect(tree.filter((route) => route.path === '*')).toHaveLength(1)
  })

  it('registers document, layout and page error boundaries at the corresponding level', () => {
    const tree = routes()
    // each told where home is, for the way out it offers from anywhere else
    const told = (route: Route) => {
      const { type, props } = draw(route.ErrorBoundary)
      expect(props).toEqual({ homePath: '/home' })
      return type
    }
    expect(told(tree[0]!)).toBe(frames.DocumentError)
    expect(tree[0]?.Layout).toBeTypeOf('function')
    expect(childrenOf(tree[0]!).every((layout) => told(layout) === frames.LayoutError)).toBe(true)
    expect(told(last(tree, '/home'))).toBe(frames.PageError)
  })

  it('prepares visible page-requested slot reads once and hands them to the document', async () => {
    let reads = 0
    let hidden = 0
    const shown = { ...manifest(), slots: { 'probe/summary': [{ id: 'probe/summary', order: 0 }] } }
    const scope: RenderRequest = {
      url: new URL('http://localhost/home'),
      locale: 'en-US',
      renderedAt: 123,
      release: { releaseId: 'release-a', clientProtocol: 5 },
      nonce: 'request-nonce',
      routeTitle: 'Home',
      cookie: undefined,
      apiOrigin: 'http://localhost',
      signal: new AbortController().signal,
      surfaces: {
        pageComponents: {
          'probe/home': async () => ({
            default: Frame,
            prefetch: async () => ({
              slotReferences: [
                { kind: 'slot', slot: 'probe/summary', id: 'probe/summary' },
                { kind: 'slot', slot: 'probe/summary', id: 'probe/summary' },
                { kind: 'slot', slot: 'probe/summary', id: 'probe/hidden' },
              ],
            }),
          }),
        },
        layoutComponents: {},
        layoutSlots: {},
        loginComponents: {},
        slotComponents: {
          'probe/summary': {
            'probe/summary': async () => ({
              default: Frame,
              prefetch: async () => {
                reads += 1
                const queries = serverQueries()
                queries.hold(['summary'], 'prepared')
                return { hydration: queries.dehydrated() }
              },
            }),
            'probe/hidden': async () => ({
              default: Frame,
              prefetch: async () => {
                hidden += 1
                return undefined
              },
            }),
          },
        },
      },
    }
    const document = await withRenderRequest(scope, async () => {
      const tree = routes(shown)
      return (
        tree[0]!.Component as unknown as (input: {
          matches: readonly { id: string; params: {} }[]
        }) => Promise<
          ReactElement<{
            hydration: { queries: readonly { queryKey: unknown; state: { data: unknown } }[] }
          }>
        >
      )({ matches: [{ id: 'page:probe/home', params: {} }] })
    })
    expect(reads).toBe(1)
    expect(hidden).toBe(0)
    expect(document.props.hydration.queries).toContainEqual(
      expect.objectContaining({
        queryKey: ['summary'],
        state: expect.objectContaining({ data: 'prepared' }),
      }),
    )
  })

  it('prepares what a layout slot will draw inside it, with what it will be handed', async () => {
    const handed: unknown[] = []
    const shown = {
      ...manifest(),
      slots: {
        'probe/dock': [{ id: 'probe/dock', order: 0 }],
        'probe/keys': [{ id: 'probe/keys', order: 0 }],
      },
    }
    const asks = (contexts: readonly unknown[]) => ({
      default: Frame,
      prefetch: async () => ({
        slotReferences: [
          { kind: 'slot' as const, slot: 'probe/keys', id: 'probe/keys', contexts },
          { kind: 'slot' as const, slot: 'probe/keys', id: 'probe/hidden', contexts },
        ],
      }),
    })
    const scope: RenderRequest = {
      url: new URL('http://localhost/home'),
      locale: 'en-US',
      renderedAt: 123,
      release: { releaseId: 'release-a', clientProtocol: 5 },
      nonce: 'request-nonce',
      routeTitle: 'Home',
      cookie: undefined,
      apiOrigin: 'http://localhost',
      signal: new AbortController().signal,
      surfaces: {
        pageComponents: { 'probe/home': async () => asks(['page']) },
        layoutComponents: {},
        layoutSlots: { [shown.pages[0]!.layout]: ['probe/dock'] },
        loginComponents: {},
        slotComponents: {
          'probe/dock': { 'probe/dock': async () => asks(['first', 'second']) },
          'probe/keys': {
            'probe/keys': async () => ({
              default: Frame,
              prefetch: async ({ contexts }) => {
                handed.push(contexts)
                return undefined
              },
            }),
          },
        },
      },
    }
    await withRenderRequest(scope, async () => {
      const tree = routes(shown)
      await (
        tree[0]!.Component as unknown as (input: {
          matches: readonly { id: string; params: {} }[]
        }) => Promise<unknown>
      )({
        matches: [
          { id: `layout:${shown.pages[0]!.layout}`, params: {} },
          { id: 'page:probe/home', params: {} },
        ],
      })
    })
    expect(handed).toEqual([['page', 'first', 'second']])
  })

  it('draws a page on its own with what it reads first, and without what its frames do', async () => {
    const reads: string[] = []
    const held = (name: string) => async () => {
      reads.push(name)
      const queries = serverQueries()
      queries.hold([name], 'prepared')
      return { hydration: queries.dehydrated() }
    }
    const shown = { ...manifest(), slots: { 'probe/bar': [{ id: 'probe/bar', order: 0 }] } }
    const scope = (address: string): RenderRequest => ({
      url: new URL(`http://localhost${address}`),
      locale: 'en-US',
      renderedAt: 123,
      release: { releaseId: 'release-a', clientProtocol: 5 },
      nonce: 'request-nonce',
      cookie: undefined,
      apiOrigin: 'http://localhost',
      signal: new AbortController().signal,
      surfaces: {
        pageComponents: {
          'probe/home': async () => ({ default: Frame, prefetch: held('page') }),
        },
        layoutComponents: {},
        layoutSlots: { 'shell/v1': ['probe/bar'] },
        loginComponents: {},
        slotComponents: {
          'probe/bar': { 'probe/bar': async () => ({ default: Frame, prefetch: held('bar') }) },
        },
      },
    })
    const drawn = (address: string) =>
      withRenderRequest(
        scope(address),
        () =>
          draw(last(routes(shown), '/home').Component) as unknown as Promise<
            ReactElement<{ state?: { queries: readonly { queryKey: unknown }[] } }>
          >,
      )
    const alone = await drawn('/home.rsc?_routes=page%3Aprobe%2Fhome')
    expect(reads).toEqual(['page'])
    expect(alone.props.state?.queries.map(({ queryKey }) => queryKey)).toEqual([['page']])
    // with the document around it, that is where the reads are made
    for (const address of [
      '/home',
      '/home.rsc',
      '/home.rsc?_routes=qualy:document,page:probe/home',
    ]) {
      const page = (await drawn(address)) as ReactElement<{ children?: ReactElement }>
      // known by the page it is, for one to cross over into the next
      expect(page.type).toBe(PageBox)
      expect(page.key).toBe('probe/home')
      expect(page.props.children?.type).toBe(frames.Surface)
    }
    expect(reads).toEqual(['page'])
  })

  it('uses the same request-local HTML layout for success and failure', () => {
    const scope: RenderRequest = {
      url: new URL('http://localhost/home.rsc'),
      locale: 'en-US',
      renderedAt: 123,
      release: { releaseId: 'release-a', clientProtocol: 5 },
      nonce: 'request-nonce',
      correlation: { requestId: 'request-a' },
      routeTitle: 'Home screen',
      cookie: undefined,
      apiOrigin: 'http://localhost',
      signal: new AbortController().signal,
      surfaces: {
        pageComponents: {},
        layoutComponents: {},
        layoutSlots: {},
        slotComponents: {},
        loginComponents: {},
      },
    }
    const layout = routes()[0]!.Layout!
    const element = withRenderRequest(scope, () => draw(layout, { children: 'failed or healthy' }))
    expect(isValidElement(element)).toBe(true)
    expect(element.type).toBe(frames.Html)
    expect(element.props).toEqual({
      locale: 'en-US',
      releaseId: 'release-a',
      title: 'Home screen',
      nonce: 'request-nonce',
      // what a failure in it is quoted by
      requestId: 'request-a',
      children: 'failed or healthy',
    })
  })
})
