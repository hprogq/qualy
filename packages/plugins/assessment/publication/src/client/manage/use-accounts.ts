import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { publicationApi, type PublicationDetail } from '../api.ts'
import { accountsRead } from '../reads.ts'
import type { ManageAt } from './place.ts'

/** everybody of a publication, as far as the page asks for them; the drawer goes along the same */
export function useAccounts(publication: PublicationDetail, at: ManageAt, enabled = true) {
  const query = useApiQuery(publicationApi).assessmentPublication
  return useQuery({
    ...query.listPublicationAccounts.queryOptions(accountsRead(publication.id, at)),
    staleTime: 30_000,
    enabled,
    placeholderData: (previous) => previous,
  })
}
