import { useCallback } from 'react'
import {
  hashKey,
  type QueryClient,
  type QueryFunction,
  type QueryKey,
  useQueryClient,
} from '@tanstack/react-query'

// What a press is going to open, read a moment before the press.
//
// An answer read this way is as good as one read at the press, for as long as
// it takes to get from the one to the other: whoever then shows it does not
// ask a second time. A write in between takes it away like any other answer.

/** how long after it was read ahead an answer is shown without being asked for again */
const AHEAD_FRESH_MS = 10_000
/** so many are remembered; past that the oldest is let go */
const REMEMBERED = 300

const ahead = new Set<string>()

/** the options of a reader, which takes an answer that was read ahead for a new one */
export const aheadOptions = <T extends { queryKey?: QueryKey; staleTime?: unknown }>(
  options: T,
): T =>
  options.staleTime !== undefined ||
  options.queryKey === undefined ||
  !ahead.has(hashKey(options.queryKey))
    ? options
    : { ...options, staleTime: AHEAD_FRESH_MS }

/** what a query's options say it reads, as `queryOptions` gives them */
interface Reading {
  readonly queryKey: QueryKey
  readonly queryFn?: unknown
}

/** reads something before it is shown; settled once it is there, or is not coming */
export const readEarly = (queries: QueryClient, { queryKey, queryFn }: Reading): Promise<void> => {
  const hash = hashKey(queryKey)
  ahead.delete(hash)
  ahead.add(hash)
  if (ahead.size > REMEMBERED) ahead.delete(ahead.values().next().value!)
  return queries.prefetchQuery({
    queryKey,
    queryFn: queryFn as QueryFunction,
    staleTime: AHEAD_FRESH_MS,
  })
}

/**
 * Reads something before it is shown. Nothing is said where it fails: whoever
 * shows it asks for itself then. A reader who saves data is not read ahead for.
 */
export const useReadAhead = (): ((...what: readonly Reading[]) => void) => {
  const queries = useQueryClient()
  return useCallback(
    (...what) => {
      const { connection } = navigator as { connection?: { readonly saveData?: boolean } }
      if (connection?.saveData === true) return
      for (const one of what) void readEarly(queries, one)
    },
    [queries],
  )
}
