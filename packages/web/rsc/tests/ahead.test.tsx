import type { ComponentType, ReactElement } from 'react'
import { Effect, Schema } from 'effect'
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { describe, expect, it, vi } from 'vitest'
import type { Manifest } from '@qualy/web-runtime'
import { PageBox } from '@qualy/web-runtime/page-box'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { SurfaceScope } from '@qualy/web-runtime/surface-scope'
import { firstScreen } from '../src/first-screen.tsx'
import { answersOf, ended, serverQueries, settle } from '../src/queries.ts'
import { readsOf } from '../src/reads.ts'
import {
  readApiExit,
  withRenderRequest,
  type DrawnAhead,
  type RenderRequest,
  type SurfaceLoader,
} from '../src/request.ts'
import { serverRoutes, stampOf, type RouteFrames } from '../src/routes.tsx'

// the browser's: to the server they are references, and nothing of them runs there
vi.mock('@qualy/web-runtime/page-box', () => ({ PageBox: () => null }))
vi.mock('@qualy/web-runtime/surface-scope', () => ({ SurfaceScope: () => null }))

// A page drawn before anybody goes to it: as it is, with what it would read written
// down instead of read, so that it can be put up at any later time.

const Round = Schema.Struct({ id: Schema.String, mine: Schema.Boolean })
const Rows = Schema.Struct({
  rows: Schema.Array(Schema.String),
  nextCursor: Schema.NullOr(Schema.String),
})
const query = { limit: Schema.optional(Schema.String), cursor: Schema.optional(Schema.String) }
const api = HttpApi.make('probe').add(
  HttpApiGroup.make('rounds').add(
    HttpApiEndpoint.get('getRound', '/rounds/:id', {
      params: { id: Schema.String },
      success: Round,
    }),
    HttpApiEndpoint.get('listClaims', '/rounds/:id/claims', {
      params: { id: Schema.String },
      query,
      success: Rows,
    }),
  ),
)

const frames = Object.fromEntries(
  [
    'Html',
    'DocumentError',
    'PageError',
    'LayoutError',
    'Document',
    'Surface',
    'Missing',
    'NotFound',
    'Empty',
  ].map((name) => [name, () => null]),
) as unknown as RouteFrames

/** a request for a page ahead of anybody going there, and what is written down of it */
const ahead = (over: Partial<RenderRequest['surfaces']> = {}) => {
  const asked: string[] = []
  const written: DrawnAhead = { reads: new Map(), surfaces: new Set() }
  const request: RenderRequest = {
    url: new URL('http://localhost/rounds/a.rsc?_routes=page%3Aprobe%2Fround'),
    locale: 'en-US',
    renderedAt: Date.now(),
    release: { releaseId: 'release-a', clientProtocol: 5 },
    cookie: undefined,
    apiOrigin: 'http://localhost',
    dispatchApi: async (sent) => {
      const { pathname, search } = new URL(sent.url)
      asked.push(pathname + search)
      return Response.json(
        pathname.endsWith('/claims')
          ? { rows: ['one'], nextCursor: null }
          : { id: 'a', mine: true },
      )
    },
    reads: new Map(),
    ahead: written,
    signal: new AbortController().signal,
    surfaces: {
      pageComponents: {},
      layoutComponents: {},
      layoutSlots: {},
      loginComponents: {},
      slotComponents: {},
      ...over,
    },
  }
  return { asked, written, request, planned: () => [...written.reads.values()] }
}

const input = { params: { id: 'a' } }
const claims = { params: { id: 'a' }, query: {} }
const round = () => {
  const key = queryKeyOf('rounds', 'getRound', input)
  return { key, exit: readApiExit(api, (client) => client.rounds.getRound(input), { key }) }
}

describe('what a page reads, where nobody has gone to it', () => {
  it('is written down by name, and not read', async () => {
    const { asked, request, planned } = ahead()
    const handed = await withRenderRequest(request, () => answersOf([round()]))
    expect(handed).toEqual({ state: { queries: [], mutations: [] }, coming: [] })
    expect(planned()).toEqual([{ key: ['rounds', 'getRound', input] }])
    expect(asked).toEqual([])
  })

  it('is read where its server entry decides by it, once', async () => {
    const { asked, request, planned } = ahead()
    await withRenderRequest(request, async () => {
      const [first, again] = [round(), round()]
      const answer = settle(await first.exit)
      expect(answer.kind === 'answer' && answer.value.mine).toBe(true)
      expect(await again.exit).toEqual(await first.exit)
      await answersOf([first])
    })
    expect(asked).toEqual(['/rounds/a'])
    expect(planned()).toHaveLength(1)
  })

  it('names a list as the page holds it: the first of its pages, or all of them in one', async () => {
    const { asked, request, planned } = ahead()
    const reads = readsOf(api, 'rounds')
    await withRenderRequest(request, () =>
      answersOf([
        reads.pages(
          'listClaims',
          claims,
          'pages',
          (client) => client.rounds.listClaims(claims),
          null,
        ),
        reads.whole('listClaims', claims, 'rows', (client, page) =>
          client.rounds.listClaims({ ...input, query: page }),
        ),
      ]),
    )
    expect(planned()).toEqual([
      { key: ['rounds', 'listClaims', claims, 'pages'], first: { from: null } },
      { key: ['rounds', 'listClaims', claims], whole: { rows: 'rows' } },
    ])
    expect(asked).toEqual([])
  })

  it('leaves to the page what cannot be read by its name', async () => {
    const { request, planned } = ahead()
    const key = queryKeyOf('rounds', 'getRound', input)
    await withRenderRequest(request, () =>
      answersOf([
        // an answer made into another, under the name of the first
        {
          key,
          exit: readApiExit(
            api,
            (client) => Effect.map(client.rounds.getRound(input), ({ id }) => id),
            { key },
          ),
        },
        // an answer under a name of the page's own
        {
          key: ['a round of mine'],
          exit: readApiExit(api, (client) => client.rounds.getRound(input), {
            key: ['a round of mine'],
          }),
        },
        // and one that was put together of several
        { key: ['together'], exit: Promise.all([round().exit, round().exit]).then(([one]) => one) },
      ]),
    )
    expect(planned()).toEqual([])
  })
})

describe('a page drawn ahead', () => {
  it('is itself, whatever it reads, and nothing is waited for', async () => {
    const { asked, request, planned } = ahead()
    const page = <main>the page</main>
    const drawn = await withRenderRequest(request, () =>
      firstScreen(<div>its outline</div>, async () => {
        const reads = [round()]
        await ended(reads)
        return { page, reads }
      }),
    )
    expect(drawn).toBe(page)
    expect(planned()).toHaveLength(1)
    expect(asked).toEqual([])
  })

  it('comes with nothing its prefetch had to read, and says what it is made of', async () => {
    const Page = () => null
    const manifest: Manifest = {
      viewer: 'authenticated',
      pages: [{ id: 'probe/round', path: '/rounds/:id', layout: 'shell/v1' }],
      layouts: [{ contract: 'shell/v1' }],
      slots: { 'probe/notice': [{ id: 'probe/notice', order: 0 }] },
      collections: {},
      context: {},
    }
    const entry: SurfaceLoader = async () => ({
      default: Page as ComponentType<any>,
      prefetch: async () => {
        const queries = serverQueries()
        const answer = settle(await round().exit)
        if (answer.kind === 'answer') queries.hold(['round'], answer.value)
        return {
          hydration: queries.dehydrated(),
          slotReferences: [{ kind: 'slot', slot: 'probe/notice', id: 'probe/notice' }],
        }
      },
    })
    const { asked, written, request } = ahead({
      pageComponents: { 'probe/round': entry },
      slotComponents: {
        'probe/notice': { 'probe/notice': async () => ({ default: Page as ComponentType<any> }) },
      },
    })
    const all = (routes: ReturnType<typeof serverRoutes>): ReturnType<typeof serverRoutes> =>
      routes.flatMap((route) => [
        route,
        ...all(('children' in route ? route.children : undefined) ?? []),
      ])
    const route = all(serverRoutes({ manifest, frames })).find(
      ({ id }) => id === 'page:probe/round',
    )!
    const drawn = await withRenderRequest(request, () =>
      (route.Component as unknown as (props: object) => Promise<ReactElement<any>>)({
        params: { id: 'a' },
      }),
    )
    // the page in its scope, and no answers around it that would be old by the time it is put up
    expect(drawn.type).toBe(SurfaceScope)
    expect(Object.keys(drawn.props.surfaces.slots)).toEqual(['probe/notice'])
    const [stamped, box] = drawn.props.children as readonly ReactElement<any>[]
    expect(stamped!.props.stamp).toBe(stampOf(manifest))
    expect(box!.type).toBe(PageBox)
    expect(asked).toEqual(['/rounds/a'])
    expect([...written.surfaces].sort()).toEqual([
      'page:probe/round',
      'slot:probe/notice:probe/notice',
    ])
  })
})
