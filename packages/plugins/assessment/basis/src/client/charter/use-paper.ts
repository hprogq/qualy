import { useCallback, useRef } from 'react'
import { useQueries } from '@qualy/web-runtime/query'
import { useApiQuery, useManifest } from '@qualy/web-runtime'
import { PagePictures } from '../../charters/files.ts'
import { basisApi, type PageOfPaper } from '../api.ts'

/**
 * The lines of some pages, each page asked for once and kept. An edition that
 * begins with what is saved here has the same pages, so those of the one it
 * began from stay in sight until its own are there.
 */
export const usePagesOf = (
  charterId: string,
  editionId: string,
  numbers: readonly number[],
): ReadonlyMap<number, PageOfPaper> => {
  const query = useApiQuery(basisApi).assessmentBasis
  const found = useQueries({
    queries: [...new Set(numbers)].map((number) => ({
      ...query.getCharterPages.queryOptions({
        params: { charterId, editionId },
        query: { number: [String(number)] },
      }),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  })
  const before = useRef<ReadonlyMap<number, PageOfPaper>>(new Map())
  const known = new Map(before.current)
  for (const { data } of found) for (const page of data?.pages ?? []) known.set(page.number, page)
  before.current = known
  return known
}

/**
 * Where the pages of a charter are to be had as they look, for the document
 * that is open; null for one that was not drawn yet.
 */
export const usePictures = (
  charterId: string,
): ((page: { readonly pictureId: string | null } | undefined) => string | null) => {
  const identity = useManifest().identity
  return useCallback(
    (page) =>
      page?.pictureId == null || identity === undefined
        ? null
        : PagePictures.at({ charterId }).contentUrl(page.pictureId, identity),
    [charterId, identity],
  )
}
