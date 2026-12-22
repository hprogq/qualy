import { useState } from 'react'
import { useQueryClient, type FetchQueryOptions, type QueryKey } from '@tanstack/react-query'

// A dialog is as tall as what it holds, so one opened before its text had
// come grew under the reader's eyes. What it will show is read first, and
// then it opens. A read that failed opens it too: the dialog says so and
// offers to try again.

export function useReady() {
  const cache = useQueryClient()
  const [waiting, wait] = useState(false)
  const ready = async <T, E, D, K extends QueryKey>(
    options: FetchQueryOptions<T, E, D, K>,
    open: () => void,
  ) => {
    wait(true)
    // a record does not change once it is written
    await cache.prefetchQuery({ ...options, staleTime: Infinity })
    wait(false)
    open()
  }
  return { waiting, ready }
}
