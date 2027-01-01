import { useMemo } from 'react'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery, useManifest, useOpenPage, useUnsaved } from '@qualy/web-runtime'
import { client } from './api.ts'
import { whereOf } from './dock.ts'

/**
 * Where the reader is, by the address alone, and whether something on the
 * page is not saved yet. What the page is about is the server's to say.
 */
export function useWhere() {
  const { pages } = useManifest()
  const open = useOpenPage()
  const unsaved = useUnsaved()
  const at = open?.object ?? open?.within
  const holds = unsaved.some((one) => one.type === at?.type && one.id === at.id)
  return useMemo(() => {
    const where = whereOf(pages, open)
    return where && { ...where, view: open?.view, unsaved: holds }
  }, [pages, open, holds])
}
export type Where = ReturnType<typeof useWhere>

const useAsked = (where: Where) => {
  const query = useApiQuery(client).assistant.getHere
  return {
    ...query.queryOptions({
      query: where ? { page: where.page, params: where.params } : {},
    }),
    staleTime: 15_000,
  }
}

/** what the page comes to, and what the assistant can do for the reader there */
export function useHere(where: Where, enabled: boolean) {
  return useQuery({
    ...useAsked(where),
    enabled,
    retry: false,
    // from one page to another the last one stands until the next is known
    placeholderData: keepPreviousData,
  })
}

/** asks for it as the pointer comes to the key, so that it is there when that is pressed */
export function useHereAhead() {
  const cache = useQueryClient()
  const asked = useAsked(useWhere())
  return () => void cache.prefetchQuery(asked)
}
