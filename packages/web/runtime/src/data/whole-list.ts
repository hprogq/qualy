import { MAX_PAGE_SIZE } from '@qualy/api-kit'

/** one page of a list that is walked by a cursor, its rows in a field of their own */
export type PageOf<Rows extends string> = { readonly nextCursor: string | null } & {
  readonly [Field in Rows]: readonly unknown[]
}

/** what a page of a list is asked for by */
export interface PageQuery {
  readonly limit: string
  readonly cursor?: string
}

/**
 * A list that is walked by a cursor, every page of it: read in turn, the largest
 * the api hands out so that it costs the fewest trips, and joined into the shape
 * of the first with no next cursor left.
 *
 * For the lists a screen has to hold whole because it counts, groups, searches or
 * resolves an address against them: a person's own filings in a round, a
 * reviewer's queue. Their size is bounded by what they are of and not by time, and
 * a screen that drew only the first page would answer for the oldest rows as if
 * they were all of them.
 *
 * A cursor handed back twice ends the walk rather than looping on it; everything
 * else about the list is the first page's, which every page repeats.
 */
export async function wholeList<const Rows extends string, P extends PageOf<Rows>>(
  read: (query: PageQuery) => Promise<P>,
  /** the field the rows of a page are in */
  rows: Rows,
  signal?: AbortSignal,
): Promise<P> {
  const limit = String(MAX_PAGE_SIZE)
  const first = await read({ limit })
  const all: unknown[] = [...first[rows]]
  const walked = new Set<string>()
  let cursor = first.nextCursor
  while (cursor !== null && !walked.has(cursor)) {
    signal?.throwIfAborted()
    walked.add(cursor)
    const next = await read({ limit, cursor })
    all.push(...next[rows])
    cursor = next.nextCursor
  }
  return { ...first, [rows]: all, nextCursor: null }
}
