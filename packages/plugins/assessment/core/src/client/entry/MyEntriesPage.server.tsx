import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf } from '@qualy/web-rsc/queries'
import { batchIdOf, keyed } from '../batch/batch-reads.server.ts'
import { readMyEntries } from './my-entries.server.ts'
import MyEntriesPage from './MyEntriesPage.tsx'

// The reader's claims as a server draws them (docs/adr/0012-rsc-data-mode.md):
// the questions and how they group, what the round has already granted, every
// claim the reader filed and how far its review has got - read as the reader
// and handed to the page, which goes on keeping them current. A claim's
// drawer, the form and the record of what was done read for themselves when
// they are opened.

export default async function MyEntries({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return <MyEntriesPage />
  const batch = { params: { batchId } }
  const handed = await answersOf([
    keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
    keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
    keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
    keyed('getMyResult', batch, (client) => client.assessment.getMyResult(batch)),
    keyed('listMyCourses', batch, (client) => client.assessment.listMyCourses(batch)),
    readMyEntries(batchId),
  ])
  return (
    <QueryHydration {...handed}>
      <MyEntriesPage />
    </QueryHydration>
  )
}
