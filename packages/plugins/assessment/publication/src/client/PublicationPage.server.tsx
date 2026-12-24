import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf, settle } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { publicationApi } from './api.ts'
import PublicationPage from './PublicationPage.tsx'
import { mineRead, openingOf, shownRead } from './reads.ts'

// The publications as a server draws them for one of the round's people
// (docs/adr/0012-rsc-data-mode.md): which there are, and the one the page
// opens on, read as the reader and handed to the page.

const recordId = Schema.is(uuidInput)

export default async function Publication({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = params['batchId']
  if (!recordId(batchId)) return <PublicationPage />
  const mine = mineRead(batchId)
  const listKey = queryKeyOf('assessmentPublication', 'listMyPublications', mine)
  const list = readApiExit(
    publicationApi,
    (client) => client.assessmentPublication.listMyPublications(mine),
    { key: listKey },
  )
  const answer = settle(await list)
  const opening =
    answer.kind === 'answer'
      ? openingOf(
          answer.value.publications,
          renderRequest().url.searchParams.get('publication') ?? '',
        )
      : undefined
  const reads: Parameters<typeof answersOf>[0][number][] = [{ key: listKey, exit: list }]
  if (opening !== undefined) {
    const shown = shownRead(opening.id, null)
    const key = queryKeyOf('assessmentPublication', 'getMyPublication', shown)
    reads.push({
      key,
      exit: readApiExit(
        publicationApi,
        (client) => client.assessmentPublication.getMyPublication(shown),
        { key },
      ),
    })
  }
  return (
    <QueryHydration {...await answersOf(reads)}>
      <PublicationPage />
    </QueryHydration>
  )
}
