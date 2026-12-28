import { useQueries } from '@qualy/web-runtime/query'
import { useApiQuery } from '@qualy/web-runtime'
import { basisApi, basisUrls, type PageOfPaper } from '../api.ts'

/** the lines of some pages, each page asked for once and kept */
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
  return new Map(
    found.flatMap(({ data }) => (data?.pages ?? []).map((page) => [page.number, page] as const)),
  )
}

/** where the picture of a page is, as wide as it is about to be shown */
export const pictureUrl = (
  { charterId, editionId }: { readonly charterId: string; readonly editionId: string },
  number: number,
  side: '1200' | '2400' = '1200',
): string =>
  basisUrls.getCharterPicture({
    params: { charterId, editionId, number: String(number) },
    query: { side },
  })
