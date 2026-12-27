import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Effect, Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { Api } from '@qualy/api-kit/local'
import type { PageAhead, ReadAhead } from '@qualy/ui-contract'
import { cursorPages, useApi, useApiQuery, usePagesAhead, useRunApi } from '@qualy/web-runtime'
import { askEarly, withEarlyPages } from '@qualy/web-runtime/early-pages'
import { askPagesWith } from '@qualy/web-runtime/pages-ahead'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { wholeList } from '@qualy/web-runtime/whole-list'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/harness.tsx'

// What a page is going to read, begun by the pointer that comes to rest on its link:
// under the names the page reads by, so that the page finds it there and asks for
// none of it again (@qualy/web-runtime, routing/use-pages-ahead.ts).

const Rows = Schema.Struct({
  rows: Schema.Array(Schema.String),
  nextCursor: Schema.NullOr(Schema.String),
})
const params = { id: Schema.String }
const query = { limit: Schema.optional(Schema.String), cursor: Schema.optional(Schema.String) }
const roundsApi = Api.local(
  HttpApiGroup.make('probeRounds').add(
    HttpApiEndpoint.get('getRound', '/probe/:id', { params, success: Schema.String }),
    HttpApiEndpoint.get('listMoves', '/probe/:id/moves', { params, query, success: Rows }),
    HttpApiEndpoint.get('listMine', '/probe/:id/mine', { params, query, success: Rows }),
  ),
)

const one = { params: { id: 'a' } }
const list = { params: { id: 'a' }, query: {} }
const reads: readonly ReadAhead[] = [
  { key: ['probeRounds', 'getRound', one] },
  { key: ['probeRounds', 'listMoves', list, 'pages'], first: {} },
  { key: ['probeRounds', 'listMine', list], whole: { rows: 'rows' } },
]

/** the page those are of, reading as pages do */
function Round() {
  const api = useApi(roundsApi)
  const named = useApiQuery(roundsApi).probeRounds
  const run = useRunApi()
  const round = useQuery(named.getRound.queryOptions(one))
  const moves = useInfiniteQuery({
    queryKey: [...named.listMoves.key(list), 'pages'],
    queryFn: ({ pageParam }) =>
      run(
        api.probeRounds.listMoves({
          ...one,
          query: pageParam === undefined ? {} : { cursor: pageParam },
        }),
      ),
    ...cursorPages,
  })
  const mine = useQuery({
    queryKey: named.listMine.key(list),
    queryFn: () =>
      wholeList((page) => run(api.probeRounds.listMine({ ...one, query: page })), 'rows'),
  })
  const said = [
    round.data ?? 'no round',
    moves.data?.pages.flatMap(({ rows }) => rows).join(' ') ?? 'no moves',
    mine.data?.rows.join(' ') ?? 'nothing of mine',
  ]
  return <h1 data-moves={String(moves.hasNextPage)}>{said.join(', ')}</h1>
}

const manifest = {
  ...emptyManifest(),
  viewer: 'authenticated' as const,
  layouts: [{ contract: 'app/v1' }],
  pages: ['here', 'there'].map((id) => ({ id: `probe/${id}`, path: `/${id}`, layout: 'app/v1' })),
}

const stubs = () => ({
  getRound: vi.fn(() => Effect.succeed('the round')),
  listMoves: vi.fn(() => Effect.succeed({ rows: ['a move'], nextCursor: 'b' })),
  listMine: vi.fn(({ query: { cursor } }: { query: { cursor?: string } }) =>
    Effect.succeed(
      cursor === undefined
        ? { rows: ['one', 'two'], nextCursor: 'b' }
        : { rows: ['three'], nextCursor: null },
    ),
  ),
})

function Frames() {
  const [there, setThere] = useState(false)
  usePagesAhead(['/here', '/there'])
  return (
    <>
      <button onClick={() => setThere(true)}>go there</button>
      {there ? <Round /> : <h1>here</h1>}
    </>
  )
}

const asked = vi.fn(async (_request: Request): Promise<Response | undefined> => undefined)
const open = async (rounds: Record<string, unknown>) => {
  window.history.replaceState(null, '', '/here')
  const client = fakeClient({ app: { getManifest: manifest }, probeRounds: rounds })
  const screen = await renderScreen({ client, route: '/here', children: <Frames /> })
  await expect.element(screen.getByRole('heading')).toHaveTextContent('here')
  await expect.poll(() => asked.mock.calls.length, { timeout: 4_000 }).toBe(1)
  await new Promise((resolve) => setTimeout(resolve, 60))
  return screen
}

let ran: string
beforeEach(() => {
  ran = window.location.href
  withEarlyPages({
    ahead: async () => undefined,
    fetch: async () => new Response(),
    decode: async () => {},
  })
  asked.mockReset()
  asked.mockImplementation(async () => {
    const page: PageAhead = {
      pathname: '/there',
      framed: false,
      stamp: 'as-now',
      flight: '',
      reads,
      code: { named: [], files: [] },
    }
    return new Response(JSON.stringify(page))
  })
  askPagesWith(asked)
})
afterEach(() => {
  askPagesWith(undefined)
  window.history.replaceState(null, '', ran)
})

it('has everything a page reads there for it, and none of it read twice', async () => {
  const rounds = stubs()
  const screen = await open(rounds)
  expect(rounds.getRound).not.toHaveBeenCalled()
  askEarly('/there', false)
  await expect.poll(() => rounds.listMine.mock.calls.length).toBe(2)
  // pressed a moment later, what is on its way is not asked for again
  askEarly('/there', true)
  await screen.getByRole('button').click()
  await expect
    .element(screen.getByRole('heading'))
    .toHaveTextContent('the round, a move, one two three')
  await expect.element(screen.getByRole('heading')).toHaveAttribute('data-moves', 'true')
  await new Promise((resolve) => setTimeout(resolve, 80))
  expect(rounds.getRound).toHaveBeenCalledOnce()
  expect(rounds.listMoves).toHaveBeenCalledOnce()
  expect(rounds.listMine).toHaveBeenCalledTimes(2)
})

it('leaves alone what was refused a moment ago', async () => {
  const rounds = { ...stubs(), getRound: vi.fn(() => Effect.fail(apiError('ACCESS_DENIED'))) }
  await open(rounds)
  askEarly('/there', false)
  await expect.poll(() => rounds.listMine.mock.calls.length).toBe(2)
  expect(rounds.getRound).toHaveBeenCalledOnce()
  askEarly('/there', false)
  await new Promise((resolve) => setTimeout(resolve, 60))
  expect(rounds.getRound).toHaveBeenCalledOnce()
})
