import { Schema } from 'effect'
import { pageNumber, uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { publicationApi } from './api.ts'
import PublicationsPage from './PublicationsPage.tsx'
import { detailRead, listRead } from './reads.ts'

// The same page as a server draws it: the list, and the publication the
// address names, read as the reader.

const recordId = Schema.is(uuidInput)

export default async function Publications({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = params['batchId']
  if (!recordId(batchId)) return <PublicationsPage />
  const { searchParams } = renderRequest().url
  const list = listRead(batchId, pageNumber(searchParams.get('page') ?? undefined))
  const listKey = queryKeyOf('assessmentPublication', 'listPublications', list)
  const reads: Parameters<typeof answersOf>[0][number][] = [
    {
      key: listKey,
      exit: readApiExit(
        publicationApi,
        (client) => client.assessmentPublication.listPublications(list),
        { key: listKey },
      ),
    },
  ]
  const open = searchParams.get('publication')
  if (recordId(open)) {
    const detail = detailRead(open)
    const key = queryKeyOf('assessmentPublication', 'getPublication', detail)
    reads.push({
      key,
      exit: readApiExit(
        publicationApi,
        (client) => client.assessmentPublication.getPublication(detail),
        { key },
      ),
    })
  }
  return (
    <QueryHydration {...await answersOf(reads)}>
      <PublicationsPage />
    </QueryHydration>
  )
}
