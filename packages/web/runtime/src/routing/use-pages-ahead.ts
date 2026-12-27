import { useContext, useEffect } from 'react'
import { useLocation } from 'react-router'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { HttpApi } from 'effect/http-api'
import { apiOfGroup } from '@qualy/api-kit/local'
import type { ReadAhead } from '@qualy/ui-contract'
import { readEarly } from '../data/read-ahead.ts'
import { wholeList, type PageOf } from '../data/whole-list.ts'
import { useRuntime } from '../runtime-context.tsx'
import { FramesStamp } from '../session/authorized-as.tsx'
import { fetchPagesAhead, readPagesWith } from './pages-ahead.ts'
import { useRedraw } from './redraw.ts'

/** an endpoint as a page reads it, found by its name and not by its type */
type Endpoint = (input: unknown) => {
  readonly queryFn?: (context: { readonly signal?: AbortSignal }) => Promise<unknown>
}
type Named = Readonly<
  Record<string, Readonly<Record<string, { readonly queryOptions: Endpoint }>> | undefined>
>

/**
 * Makes the reads of a page by their names, as the page would make them. One whose
 * api nobody here has defined yet waits for the page's code, which defines it; left
 * undefined by that as well, it is the page's to make.
 */
const readByName =
  (queries: QueryClient, utilsFor: (api: HttpApi.Constraint) => unknown) =>
  (reads: readonly ReadAhead[], code: Promise<unknown>): Promise<unknown> =>
    Promise.all(
      reads.map(async ({ key, first, whole }) => {
        // refused a moment ago, it is not asked for again on the chance that it is not now
        if (queries.getQueryState(key)?.status === 'error') return
        const [group, endpoint, input] = key as readonly [string, string, unknown]
        if (apiOfGroup(group) === undefined) await code
        const api = apiOfGroup(group)
        const named = api === undefined ? undefined : (utilsFor(api) as Named)[group]?.[endpoint]
        if (named === undefined) return
        // Not given up with whoever shows it first, as a page's own read is: the
        // outline of a page may leave for the page itself while it is on its way.
        const asked = (what: unknown) => named.queryOptions(what).queryFn!({})
        await readEarly(queries, {
          queryKey: key,
          queryFn: async () => {
            if (first !== undefined) {
              return { pages: [await asked(input)], pageParams: [first.from] }
            }
            if (whole === undefined) return asked(input)
            const { query, ...rest } = input as { readonly query?: object }
            return wholeList(
              (page) => asked({ ...rest, query: { ...query, ...page } }) as Promise<PageOf<string>>,
              whole.rows,
            )
          },
        })
      }),
    )

/** how often it is looked whether there is still something going on */
const LOOK_MS = 200

/** the page is looked at, has nothing to do, and waits for nothing it asked for */
const quiet = (queries: QueryClient, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const look = () => {
      if (signal.aborted) reject(signal.reason as Error)
      else if (document.visibilityState === 'hidden')
        document.addEventListener('visibilitychange', look, { once: true, signal })
      else if (queries.isFetching() > 0) setTimeout(look, LOOK_MS)
      else if (typeof requestIdleCallback === 'undefined') setTimeout(resolve)
      else requestIdleCallback(() => resolve(), { timeout: 1_000 })
    }
    setTimeout(look, LOOK_MS)
  })

/**
 * Holds the pages some addresses lead to, for the press that opens one of them
 * (pages-ahead.ts): said by a shell of its own navigation, the nearest first. A
 * reader who saves data has nothing fetched for them that they did not ask for.
 */
export function usePagesAhead(addresses: readonly string[]): void {
  const queries = useQueryClient()
  const { utilsFor } = useRuntime()
  const { pathname } = useLocation()
  const { redraw } = useRedraw()
  const frames = useContext(FramesStamp)
  const written = addresses.join('\n')
  useEffect(() => readPagesWith(readByName(queries, utilsFor)), [queries, utilsFor])
  useEffect(() => {
    const { connection } = navigator as { connection?: { readonly saveData?: boolean } }
    if (written === '' || connection?.saveData === true) return
    const given = new AbortController()
    const { signal } = given
    fetchPagesAhead(written.split('\n'), () => quiet(queries, signal), signal)
      .then((stamp) => {
        // what the reader may do has changed under the frames they stand in
        if (stamp !== undefined && frames !== undefined && stamp !== frames) return redraw()
      })
      // given up as the reader went on, or cut off: it is tried again from the next page
      .catch(() => {})
    return () => given.abort()
  }, [written, pathname, queries, frames, redraw])
}
