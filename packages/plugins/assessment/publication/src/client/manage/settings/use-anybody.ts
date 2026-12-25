import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { publicationApi } from '../../api.ts'

export interface Somebody {
  readonly participantId: string
  readonly displayName: string
  readonly unit: string | null
}

const MOST = 8

/** the first of a publication, by the order they are numbered in: whoever that is, nobody was picked out */
export function useAnybody(publicationId: string, words = '', enabled = true) {
  const query = useApiQuery(publicationApi).assessmentPublication
  return useQuery({
    ...query.listPublicationAccounts.queryOptions({
      params: { publicationId },
      query: {
        page: '1',
        limit: String(MOST),
        sort: 'number',
        ...(words === '' ? {} : { q: words }),
      },
    }),
    enabled,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  })
}
