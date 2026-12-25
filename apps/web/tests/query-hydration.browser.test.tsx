import {
  QueryClient,
  QueryClientProvider,
  dehydrate,
  type QueryFunction,
  type QueryKey,
} from '@tanstack/react-query'
import { useInfiniteQuery, useQuery, useQueries } from '@qualy/web-runtime/query'
import { StrictMode, Suspense, lazy, useLayoutEffect, useState, type ReactNode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { QueryHydration, type Arrival } from '@qualy/web-runtime/query-hydration'

// A read the server had not finished when the html went out follows it: the
// page draws it on its way, does not ask for it again, and has it where it
// reads once it lands - or asks for it itself when the server could not
// answer for it.

const KEY: QueryKey = ['assessment', 'listParticipantScores', { params: { batchId: 'b' } }]

/** a read the page makes, counted */
function Reader({ ask }: { ask: QueryFunction<string, QueryKey> }) {
  const read = useQuery({ queryKey: KEY, queryFn: ask })
  return <p data-testid="read">{read.isPending ? 'on its way' : read.data}</p>
}

const drawn = (
  arrival: Promise<Arrival>,
  ask: QueryFunction<string, QueryKey>,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) => {
  const router = createMemoryRouter([
    {
      path: '*',
      element: (
        <QueryHydration
          state={{ queries: [], mutations: [] }}
          coming={[{ queryKey: KEY, arrival }]}
        >
          <Reader ask={ask} />
        </QueryHydration>
      ),
    },
  ])
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

/** a promise and the hand that settles it */
const held = () => {
  let land!: (arrival: Arrival) => void
  const arrival = new Promise<Arrival>((resolve) => {
    land = resolve
  })
  return { arrival, land }
}

describe('a read that follows the html', () => {
  it('keeps handoffs local and restores normal observers after the boundary unmounts', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } })
    const server = new QueryClient()
    server.setQueryData(KEY, 'server')
    const ask = vi.fn(() => Promise.resolve('fresh'))
    function Parent() {
      const [handed, setHanded] = useState(true)
      return (
        <>
          <button onClick={() => setHanded(false)}>Leave</button>
          {handed ? (
            <QueryHydration state={dehydrate(server)}>
              <Reader ask={ask} />
            </QueryHydration>
          ) : (
            <Reader ask={ask} />
          )}
        </>
      )
    }
    await render(
      <QueryClientProvider client={client}>
        <Parent />
      </QueryClientProvider>,
    )
    // An explicit global policy is respected as well as per-observer options.
    await expect.poll(() => ask.mock.calls.length).toBe(1)
    expect(client.getQueryDefaults(KEY)).toEqual({})
    await page.getByRole('button', { name: 'Leave' }).click()
    await expect.poll(() => ask.mock.calls.length).toBe(2)
    expect(client.getQueryDefaults(KEY)).toEqual({})
  })
  it('does not follow an abandoned suspended render or mutate its defaults', async () => {
    const client = new QueryClient()
    const read = held()
    const forever = new Promise<void>(() => {})
    function Suspend(): never {
      throw forever
    }
    await render(
      <QueryClientProvider client={client}>
        <Suspense fallback={<p>Suspended</p>}>
          <QueryHydration
            state={{ queries: [], mutations: [] }}
            coming={[{ queryKey: KEY, arrival: read.arrival }]}
          >
            <Suspend />
          </QueryHydration>
        </Suspense>
      </QueryClientProvider>,
    )
    await expect.element(page.getByText('Suspended')).toBeVisible()
    read.land({ kind: 'answer', value: 'must not land' })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(client.getQueryData(KEY)).toBeUndefined()
    expect(client.getQueryDefaults(KEY)).toEqual({})
    expect(client.getQueryState(KEY)?.fetchStatus).not.toBe('fetching')
  })
  it('continues a handed read through StrictMode effect replay', async () => {
    const client = new QueryClient()
    const read = held()
    const ask = vi.fn(() => Promise.resolve('client'))
    await render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <QueryHydration
            state={{ queries: [], mutations: [] }}
            coming={[{ queryKey: KEY, arrival: read.arrival }]}
          >
            <Reader ask={ask} />
          </QueryHydration>
        </QueryClientProvider>
      </StrictMode>,
    )
    read.land({ kind: 'answer', value: 'server' })
    await expect.element(page.getByTestId('read')).toHaveTextContent('server')
    expect(ask).not.toHaveBeenCalled()
  })
  it('does not start a fallback after a cold boundary unmounts', async () => {
    const client = new QueryClient()
    const read = held()
    const ask = vi.fn(() => Promise.resolve('client'))
    const view = await drawn(read.arrival, ask, client)
    await view.unmount()
    read.land({ kind: 'ask' })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(ask).not.toHaveBeenCalled()
    expect(client.getQueryState(KEY)?.fetchStatus).toBe('idle')
  })
  it('preserves select and combined results for heterogeneous observers', async () => {
    const server = new QueryClient()
    server.setQueryData(KEY, { count: 3 })
    server.setQueryData(['label'], 'ready')
    const ask = vi.fn(() => Promise.resolve({ count: 0 }))
    function Combined() {
      const result = useQueries({
        queries: [
          { queryKey: KEY, queryFn: ask, select: (value: { count: number }) => value.count },
          { queryKey: ['label'], queryFn: () => Promise.resolve('asked') },
        ],
        combine: ([count, label]) => `${count.data} ${label.data}`,
      })
      return <p>{result}</p>
    }
    const client = new QueryClient()
    await render(
      <QueryClientProvider client={client}>
        <QueryHydration state={dehydrate(server)}>
          <Combined />
        </QueryHydration>
      </QueryClientProvider>,
    )
    await expect.element(page.getByText('3 ready')).toBeVisible()
    expect(ask).not.toHaveBeenCalled()
  })
  it('does not re-read fresh server data on first mount', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const server = new QueryClient()
    server.setQueryData(KEY, 'server')
    const ask = vi.fn(() => Promise.resolve('asked'))
    const state = dehydrate(server)
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryHydration state={state}>
            <Reader ask={ask} />
          </QueryHydration>
        ),
      },
    ])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await expect.element(page.getByTestId('read')).toHaveTextContent('server')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ask).not.toHaveBeenCalled()
  })
  it('follows a second handoff when the boundary is reused', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const second = held()
    const ask = vi.fn(() => Promise.resolve('client-b'))
    function Switched() {
      const [next, setNext] = useState(false)
      const key = next ? ['test', 'b'] : ['test', 'a']
      return (
        <>
          <button onClick={() => setNext(true)}>Next</button>
          <QueryHydration
            state={{ queries: [], mutations: [] }}
            coming={next ? [{ queryKey: key, arrival: second.arrival }] : []}
          >
            <input aria-label="Draft" />
            <QueryReader queryKey={key} />
          </QueryHydration>
        </>
      )
    }
    function QueryReader({ queryKey }: { queryKey: QueryKey }) {
      const query = useQuery({ queryKey, queryFn: ask })
      return <p data-testid="switched">{query.data ?? 'pending'}</p>
    }
    const router = createMemoryRouter([{ path: '*', element: <Switched /> }])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await page.getByRole('textbox', { name: 'Draft' }).fill('unfinished')
    const original = page.getByRole('textbox', { name: 'Draft' }).element()
    await page.getByRole('button', { name: 'Next' }).click()
    second.land({ kind: 'answer', value: 'server-b' })
    await expect
      .element(page.getByTestId('switched'), { timeout: 1500 })
      .toHaveTextContent('server-b')
    expect(page.getByRole('textbox', { name: 'Draft' }).element()).toBe(original)
    expect((original as HTMLInputElement).value).toBe('unfinished')
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it('keeps a reused boundary handoff when it settles before a child resumes', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const second = held()
    const ask = vi.fn(() => Promise.resolve('client-b'))
    let ready = false
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    const key = ['test', 'b']
    function Pending() {
      if (!ready) throw wait
      const read = useQuery({ queryKey: key, queryFn: ask })
      return <p data-testid="switched">{read.data ?? 'pending'}</p>
    }
    function Parent() {
      const [next, setNext] = useState(false)
      return (
        <>
          <button onClick={() => setNext(true)}>Next</button>
          <QueryHydration
            state={{ queries: [], mutations: [] }}
            coming={next ? [{ queryKey: key, arrival: second.arrival }] : []}
          >
            {next && (
              <Suspense fallback={<p>Waiting</p>}>
                <Pending />
              </Suspense>
            )}
          </QueryHydration>
        </>
      )
    }
    const router = createMemoryRouter([{ path: '*', element: <Parent /> }])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await page.getByRole('button', { name: 'Next' }).click()
    await expect.element(page.getByText('Waiting')).toBeVisible()
    second.land({ kind: 'answer', value: 'server-b' })
    ready = true
    release()
    await expect
      .element(page.getByTestId('switched'), { timeout: 1500 })
      .toHaveTextContent('server-b')
    expect(ask).not.toHaveBeenCalled()
  })
  it('does not replay a failed handoff when its parent rerenders', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    const ask = vi.fn(() => Promise.reject(new Error('offline')))
    function Parent() {
      const [count, setCount] = useState(0)
      return (
        <>
          <button onClick={() => setCount(count + 1)}>Rerender</button>
          <QueryHydration
            state={{ queries: [], mutations: [] }}
            coming={[{ queryKey: KEY, arrival: read.arrival }]}
          >
            <Reader ask={ask} />
          </QueryHydration>
        </>
      )
    }
    const router = createMemoryRouter([{ path: '*', element: <Parent /> }])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    read.land({ kind: 'ask' })
    await expect.poll(() => client.getQueryState(KEY)?.status).toBe('error')
    await page.getByRole('button', { name: 'Rerender' }).click()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it('shows a server refusal without starting an unnecessary cache refresh', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(KEY, 'cached', { updatedAt: Date.now() - 10_000 })
    const server = new QueryClient()
    server
      .getQueryCache()
      .build(server, { queryKey: KEY })
      .setState({
        status: 'error',
        error: { _tag: 'REFUSED' } as unknown as Error,
        errorUpdatedAt: Date.now(),
        errorUpdateCount: 1,
      })
    const state = dehydrate(server, {
      shouldDehydrateQuery: () => true,
      shouldRedactErrors: () => false,
    })
    const ask = vi.fn(() => Promise.resolve('unnecessary'))
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryHydration state={state}>
            <Reader ask={ask} />
          </QueryHydration>
        ),
      },
    ])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await expect.poll(() => client.getQueryState(KEY)?.status).toBe('error')
    expect(client.getQueryData(KEY)).toBeUndefined()
    expect(client.getQueryState(KEY)?.error).toEqual({ _tag: 'REFUSED' })
    expect(ask).not.toHaveBeenCalled()
  })

  it('applies a refusal over an unfinished older cache read', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let release!: (value: string) => void
    let signal!: AbortSignal
    const older = new Promise<string>((resolve) => {
      release = resolve
    })
    void client
      .fetchQuery({
        queryKey: KEY,
        queryFn: ({ signal: value }) => {
          signal = value
          return older
        },
      })
      .catch(() => {})
    const server = new QueryClient()
    server
      .getQueryCache()
      .build(server, { queryKey: KEY })
      .setState({
        status: 'error',
        error: { _tag: 'REFUSED' } as unknown as Error,
        errorUpdatedAt: Date.now(),
        errorUpdateCount: 1,
        fetchStatus: 'idle',
      })
    const state = dehydrate(server, {
      shouldDehydrateQuery: () => true,
      shouldRedactErrors: () => false,
    })
    function ReadRefusal() {
      const read = useQuery({ queryKey: KEY, queryFn: () => older })
      return (
        <p data-testid="pending-refusal">
          {read.error ? (read.error as unknown as { _tag: string })._tag : (read.data ?? 'pending')}
        </p>
      )
    }
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryHydration state={state}>
            <ReadRefusal />
          </QueryHydration>
        ),
      },
    ])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await expect.element(page.getByTestId('pending-refusal')).toHaveTextContent('REFUSED')
    expect(signal.aborted).toBe(true)
    release('old data')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(client.getQueryState(KEY)?.status).toBe('error')
    expect(client.getQueryData(KEY)).toBeUndefined()
  })

  it('does not admit an older in-flight read that settles as the refusal commits', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let release!: (value: string) => void
    const older = new Promise<string>((resolve) => {
      release = resolve
    })
    void client.fetchQuery({ queryKey: KEY, queryFn: () => older }).catch(() => {})
    const server = new QueryClient()
    server
      .getQueryCache()
      .build(server, { queryKey: KEY })
      .setState({
        status: 'error',
        error: { _tag: 'REFUSED' } as unknown as Error,
        errorUpdatedAt: Date.now(),
        errorUpdateCount: 1,
        fetchStatus: 'idle',
      })
    const state = dehydrate(server, {
      shouldDehydrateQuery: () => true,
      shouldRedactErrors: () => false,
    })
    function SettleOnCommit() {
      useLayoutEffect(() => {
        release('old')
      }, [])
      const read = useQuery({ queryKey: KEY, queryFn: () => older })
      return (
        <p data-testid="commit-refusal">
          {read.error ? (read.error as unknown as { _tag: string })._tag : (read.data ?? 'pending')}
        </p>
      )
    }
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryHydration state={state}>
            <SettleOnCommit />
          </QueryHydration>
        ),
      },
    ])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await expect.element(page.getByTestId('commit-refusal')).toHaveTextContent('REFUSED')
    expect(client.getQueryData(KEY)).toBeUndefined()
  })

  it('does not apply a refused snapshot over a cache entry changed before commit', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(KEY, 'cached')
    const server = new QueryClient()
    server
      .getQueryCache()
      .build(server, { queryKey: KEY })
      .setState({
        status: 'error',
        error: { _tag: 'REFUSED' } as unknown as Error,
        errorUpdatedAt: Date.now(),
        errorUpdateCount: 1,
      })
    const state = dehydrate(server, {
      shouldDehydrateQuery: () => true,
      shouldRedactErrors: () => false,
    })
    function ChangeDuringCommit() {
      useLayoutEffect(() => {
        client.setQueryData(KEY, 'newer local result')
      }, [])
      return null
    }
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryHydration state={state}>
            <ChangeDuringCommit />
          </QueryHydration>
        ),
      },
    ])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    expect(client.getQueryData(KEY)).toBe('newer local result')
    expect(client.getQueryState(KEY)?.status).toBe('success')
  })

  it('does not apply a refused snapshot to a new identity cache', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(KEY, 'old identity')
    const server = new QueryClient()
    server
      .getQueryCache()
      .build(server, { queryKey: KEY })
      .setState({
        status: 'error',
        error: { _tag: 'REFUSED' } as unknown as Error,
        errorUpdatedAt: Date.now(),
        errorUpdateCount: 1,
      })
    const state = dehydrate(server, {
      shouldDehydrateQuery: () => true,
      shouldRedactErrors: () => false,
    })
    function ChangeDuringCommit() {
      useLayoutEffect(() => {
        client.clear()
        client.setQueryData(KEY, 'new identity')
      }, [])
      return null
    }
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryHydration state={state}>
            <ChangeDuringCommit />
          </QueryHydration>
        ),
      },
    ])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    expect(client.getQueryData(KEY)).toBe('new identity')
    expect(client.getQueryState(KEY)?.status).toBe('success')
  })
  it('refreshes an arrival invalidated while it is in flight', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ask = vi.fn(() => Promise.resolve('new'))
    const read = held()
    await drawn(read.arrival, ask, client)
    await expect.element(page.getByTestId('read')).toHaveTextContent('on its way')
    void client.invalidateQueries({ queryKey: KEY })
    read.land({ kind: 'answer', value: 'old' })
    await expect.poll(() => client.getQueryData(KEY), { timeout: 1500 }).toBe('new')
    // The second read closes the window in which another invalidation
    // could be coalesced into the first read.
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('revalidates an event that arrives while the fallback read is in flight', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    let release!: (value: string) => void
    const first = new Promise<string>((resolve) => {
      release = resolve
    })
    const ask = vi
      .fn()
      .mockImplementationOnce(() => first)
      .mockResolvedValue('newest')
    await drawn(read.arrival, ask, client)
    void client.invalidateQueries({ queryKey: KEY })
    read.land({ kind: 'answer', value: 'old' })
    await expect.poll(() => ask.mock.calls.length).toBe(1)
    void client.invalidateQueries({ queryKey: KEY })
    release('still-old')
    await expect.poll(() => client.getQueryData(KEY)).toBe('newest')
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('keeps a newer cache write instead of a late server snapshot', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    await drawn(read.arrival, ask, client)
    client.setQueryData(KEY, 'written locally')
    read.land({ kind: 'answer', value: 'old' })
    await expect.element(page.getByTestId('read')).toHaveTextContent('written locally')
    await expect.poll(() => client.getQueryState(KEY)?.fetchStatus).toBe('idle')
    expect(client.getQueryData(KEY)).toBe('written locally')
    expect(ask).not.toHaveBeenCalled()
  })

  it('never invalidates a replacement cache entry after the old cache is cleared', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    await drawn(read.arrival, ask, client)
    void client.invalidateQueries({ queryKey: KEY })
    client.clear()
    client.setQueryData(KEY, 'new identity')
    read.land({ kind: 'answer', value: 'old identity' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(client.getQueryData(KEY)).toBe('new identity')
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(false)
    expect(ask).not.toHaveBeenCalled()
  })

  it('does not start a fallback read after the handed query is cancelled', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    await drawn(read.arrival, ask, client)
    void client.invalidateQueries({ queryKey: KEY })
    await client.cancelQueries({ queryKey: KEY })
    read.land({ kind: 'answer', value: 'old' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ask).not.toHaveBeenCalled()
    expect(client.getQueryData(KEY)).toBeUndefined()
  })

  it('does not start an ask that arrives after cancellation', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    await drawn(read.arrival, ask, client)
    await client.cancelQueries({ queryKey: KEY })
    read.land({ kind: 'ask' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ask).not.toHaveBeenCalled()
    expect(client.getQueryData(KEY)).toBeUndefined()
  })

  it('aborts an active fallback when its query is cancelled', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    let signal!: AbortSignal
    const ask = vi.fn(({ signal: received }: { signal: AbortSignal }) => {
      signal = received
      return new Promise<string>((_resolve, reject) => {
        received.addEventListener('abort', () => reject(new Error('aborted')))
      })
    })
    await drawn(read.arrival, ask, client)
    read.land({ kind: 'ask' })
    await expect.poll(() => ask.mock.calls.length).toBe(1)
    expect(signal.aborted).toBe(false)
    await client.cancelQueries({ queryKey: KEY })
    await expect.poll(() => signal.aborted).toBe(true)
    expect(client.getQueryData(KEY)).toBeUndefined()
  })

  it('accepts a fallback that finishes normally without aborting it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    let signal!: AbortSignal
    const ask = vi.fn(({ signal: received }: { signal: AbortSignal }) => {
      signal = received
      return Promise.resolve('fresh')
    })
    await drawn(read.arrival, ask, client)
    read.land({ kind: 'ask' })
    await expect.poll(() => client.getQueryData(KEY)).toBe('fresh')
    expect(signal.aborted).toBe(false)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('aborts an active fallback read when its cache is cleared', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    let aborted = false
    const ask = vi.fn(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('aborted'))
          })
        }),
    )
    await drawn(read.arrival, ask, client)
    void client.invalidateQueries({ queryKey: KEY })
    read.land({ kind: 'answer', value: 'old' })
    await expect.poll(() => ask.mock.calls.length).toBe(1)
    client.clear()
    await expect.poll(() => aborted).toBe(true)
    expect(client.getQueryData(KEY)).toBeUndefined()
  })

  it('revalidates an existing cache value after a later server arrival', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(KEY, 'cached')
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    await drawn(read.arrival, ask, client)
    read.land({ kind: 'answer', value: 'server' })
    await expect.element(page.getByTestId('read')).toHaveTextContent('asked')
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('does not replace a newer local write while a warm handoff is pending', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(KEY, 'cached')
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    await drawn(read.arrival, ask, client)
    client.setQueryData(KEY, 'locally updated')
    read.land({ kind: 'answer', value: 'old server' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(client.getQueryData(KEY)).toBe('locally updated')
    expect(ask).not.toHaveBeenCalled()
  })

  it('retains the original warm snapshot when the boundary is rerendered', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(KEY, 'cached')
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    function Parent() {
      const [count, setCount] = useState(0)
      return (
        <>
          <button onClick={() => setCount(count + 1)}>Rerender</button>
          <QueryHydration
            state={{ queries: [], mutations: [] }}
            coming={[{ queryKey: KEY, arrival: read.arrival }]}
          >
            <Reader ask={ask} />
          </QueryHydration>
        </>
      )
    }
    const router = createMemoryRouter([{ path: '*', element: <Parent /> }])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    client.setQueryData(KEY, 'locally updated')
    await page.getByRole('button', { name: 'Rerender' }).click()
    read.land({ kind: 'answer', value: 'old server' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(client.getQueryData(KEY)).toBe('locally updated')
    expect(ask).not.toHaveBeenCalled()
  })

  it('does not refresh a replacement query after a warm handoff loses its identity', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(KEY, 'old identity')
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    await drawn(read.arrival, ask, client)
    client.clear()
    client.setQueryData(KEY, 'new identity')
    read.land({ kind: 'answer', value: 'old server' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(client.getQueryData(KEY)).toBe('new identity')
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(false)
    expect(ask).not.toHaveBeenCalled()
  })

  it('does not refresh a warm handoff after its boundary unmounts', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(KEY, 'cached')
    const read = held()
    const ask = vi.fn(() => Promise.resolve('asked'))
    const view = await drawn(read.arrival, ask, client)
    await view.unmount()
    read.land({ kind: 'answer', value: 'server' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(client.getQueryData(KEY)).toBe('cached')
    expect(ask).not.toHaveBeenCalled()
  })

  it('keeps the invalidated query failed when its replacement read fails', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    const ask = vi.fn(() => Promise.reject(new Error('offline')))
    await drawn(read.arrival, ask, client)
    void client.invalidateQueries({ queryKey: KEY })
    read.land({ kind: 'answer', value: 'old' })
    await expect.poll(() => client.getQueryState(KEY)?.status).toBe('error')
    expect(client.getQueryData(KEY)).toBeUndefined()
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(true)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('marks an arrival invalidated before any reader mounts as stale', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = held()
    const ask = vi.fn(() => Promise.resolve('new'))
    function Later() {
      const [show, setShow] = useState(false)
      return (
        <>
          <button onClick={() => setShow(true)}>Open</button>
          {show && <Reader ask={ask} />}
        </>
      )
    }
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryHydration
            state={{ queries: [], mutations: [] }}
            coming={[{ queryKey: KEY, arrival: read.arrival }]}
          >
            <Later />
          </QueryHydration>
        ),
      },
    ])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    void client.invalidateQueries({ queryKey: KEY })
    read.land({ kind: 'answer', value: 'old' })
    await expect.poll(() => client.getQueryState(KEY)?.fetchStatus).toBe('idle')
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(true)
    await page.getByRole('button', { name: 'Open' }).click()
    await expect.element(page.getByTestId('read')).toHaveTextContent('new')
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it('is drawn on its way, not asked again, and lands where the page reads', async () => {
    const ask = vi.fn(() => Promise.resolve('asked'))
    const read = held()
    await drawn(read.arrival, ask)
    await expect.element(page.getByTestId('read')).toHaveTextContent('on its way')
    read.land({ kind: 'answer', value: 'from the server' })
    await expect.element(page.getByTestId('read')).toHaveTextContent('from the server')
    expect(ask).not.toHaveBeenCalled()
  })

  it("is the page's own asking when the server could not answer for it", async () => {
    const ask = vi.fn(() => Promise.resolve('asked'))
    const read = held()
    await drawn(read.arrival, ask)
    await expect.element(page.getByTestId('read')).toHaveTextContent('on its way')
    read.land({ kind: 'ask' })
    await expect.element(page.getByTestId('read')).toHaveTextContent('asked')
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('is on its way in the first frame even when it has already landed', async () => {
    const ask = vi.fn(() => Promise.resolve('asked'))
    const frames: string[] = []
    function Watch() {
      const read = useQuery({ queryKey: KEY, queryFn: ask })
      frames.push(read.isPending ? 'pending' : 'landed')
      return null
    }
    const client = new QueryClient()
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryHydration
            state={{ queries: [], mutations: [] }}
            coming={[{ queryKey: KEY, arrival: Promise.resolve({ kind: 'answer', value: 'x' }) }]}
          >
            <Watch />
          </QueryHydration>
        ),
      },
    ])
    await render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    // drawn as the html drew it, then as it is
    await expect.poll(() => frames.at(-1)).toBe('landed')
    expect(frames[0]).toBe('pending')
    expect(ask).not.toHaveBeenCalled()
  })

  it('hydrates a delayed reader from its HTML snapshot after the score has reached the live cache', async () => {
    const ask = vi.fn(() => Promise.resolve('asked'))
    const client = new QueryClient()
    const arrival = held()
    const frames: (string | undefined)[] = []
    function Score() {
      const read = useQuery({ queryKey: KEY, queryFn: ask })
      const value = read.data ?? 'on its way'
      frames.push(value)
      return <p data-testid="selective-score">{value}</p>
    }
    const tree = (cache: QueryClient, answer: Promise<Arrival>, score: ReactNode) => (
      <QueryClientProvider client={cache}>
        <RouterProvider
          router={createMemoryRouter([
            {
              path: '*',
              element: (
                <QueryHydration
                  state={{ queries: [], mutations: [] }}
                  coming={[{ queryKey: KEY, arrival: answer }]}
                >
                  <Suspense>{score}</Suspense>
                </QueryHydration>
              ),
            },
          ])}
        />
      </QueryClientProvider>
    )
    const host = document.createElement('div')
    host.innerHTML = renderToString(tree(new QueryClient(), new Promise(() => {}), <Score />))
    document.body.append(host)
    const original = host.querySelector('p')
    frames.length = 0
    let resume!: (component: { default: typeof Score }) => void
    const DelayedScore = lazy(
      () =>
        new Promise<{ default: typeof Score }>((resolve) => {
          resume = resolve
        }),
    )
    const errors: unknown[] = []
    const root = hydrateRoot(host, tree(client, arrival.arrival, <DelayedScore />), {
      onRecoverableError: (error) => errors.push(error),
    })
    try {
      await expect.poll(() => resume).toBeTypeOf('function')
      arrival.land({ kind: 'answer', value: '3.00' })
      await expect.poll(() => client.getQueryData(KEY)).toBe('3.00')
      expect(original?.textContent).toBe('on its way')
      resume({ default: Score })
      await expect.poll(() => host.querySelector('p')?.textContent).toBe('3.00')
      expect(frames[0]).toBe('on its way')
      expect(host.querySelector('p')).toBe(original)
      expect(errors).toEqual([])
      expect(ask).not.toHaveBeenCalled()
    } finally {
      root.unmount()
      host.remove()
    }
  })
})

// A list read a page at a time is handed over as its first page, held the way
// the list keeps its pages, and goes on from there.
describe('a list whose first page came with the html', () => {
  const LIST: QueryKey = ['assessment', 'listMyScoreMoves', 'pages']
  const pageOf = (cursor: number) => ({ rows: [`row ${String(cursor)}`], next: cursor + 1 })

  function List({ ask }: { ask: (cursor: number) => Promise<ReturnType<typeof pageOf>> }) {
    const list = useInfiniteQuery({
      queryKey: LIST,
      initialPageParam: 0,
      queryFn: ({ pageParam }) => ask(pageParam),
      getNextPageParam: (last) => last.next,
    })
    return (
      <>
        <p data-testid="rows">
          {list.data?.pages.flatMap(({ rows }) => rows).join(', ') ?? 'on its way'}
        </p>
        <button type="button" onClick={() => void list.fetchNextPage()}>
          more
        </button>
      </>
    )
  }
  const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const around = (hydration: ReactNode) =>
    render(<QueryClientProvider client={client()}>{hydration}</QueryClientProvider>)
  const rows = page.getByTestId('rows')

  it('is not asked for again, and goes on to the second', async () => {
    const server = new QueryClient()
    server.setQueryData(LIST, { pages: [pageOf(0)], pageParams: [0] })
    const ask = vi.fn((cursor: number) => Promise.resolve(pageOf(cursor)))
    await around(
      <QueryHydration state={dehydrate(server)}>
        <List ask={ask} />
      </QueryHydration>,
    )
    await expect.element(rows).toHaveTextContent('row 0')
    expect(ask).not.toHaveBeenCalled()
    await page.getByRole('button', { name: 'more' }).click()
    await expect.element(rows).toHaveTextContent('row 0, row 1')
    expect(ask).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('lands as pages when it follows the html, whoever answers for it', async () => {
    for (const [arrival, asked] of [
      [{ kind: 'answer', value: { pages: [pageOf(0)], pageParams: [0] } }, []],
      [{ kind: 'ask' }, [0]],
    ] as const) {
      const { arrival: coming, land } = held()
      const ask = vi.fn((cursor: number) => Promise.resolve(pageOf(cursor)))
      const { unmount } = await around(
        <QueryHydration
          state={{ queries: [], mutations: [] }}
          coming={[{ queryKey: LIST, arrival: coming }]}
        >
          <List ask={ask} />
        </QueryHydration>,
      )
      await expect.element(rows).toHaveTextContent('on its way')
      land(arrival)
      await expect.element(rows).toHaveTextContent('row 0')
      expect(ask.mock.calls.map(([cursor]) => cursor)).toEqual(asked)
      await page.getByRole('button', { name: 'more' }).click()
      await expect.element(rows).toHaveTextContent('row 0, row 1')
      await unmount()
    }
  })
})
