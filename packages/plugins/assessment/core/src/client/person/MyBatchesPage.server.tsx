import { pageNumber } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { assessmentApi } from '../api.ts'
import MyBatchesPage from './MyBatchesPage.tsx'
import { OWN_PAGE, ownRoundsRead } from './reads.ts'

// The reader's rounds as a server draws them (docs/adr/0012-rsc-data-mode.md):
// the page of them the address names.

export default async function MyBatches() {
  const asked = ownRoundsRead(
    pageNumber(renderRequest().url.searchParams.get(OWN_PAGE) ?? undefined),
  )
  const key = queryKeyOf('assessment', 'listMyBatches', asked)
  const handed = await answersOf([
    {
      key,
      exit: readApiExit(assessmentApi, (client) => client.assessment.listMyBatches(asked), {
        key,
      }),
    },
  ])
  return (
    <QueryHydration {...handed}>
      <MyBatchesPage />
    </QueryHydration>
  )
}
