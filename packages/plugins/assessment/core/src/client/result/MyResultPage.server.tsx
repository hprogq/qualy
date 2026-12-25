import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf } from '@qualy/web-rsc/queries'
import { batchIdOf, keyed } from '../batch/batch-reads.server.ts'
import { readMyEntries } from '../entry/my-entries.server.ts'
import { readScoreMoves } from '../score/score-moves.server.ts'
import MyResultPage from './MyResultPage.tsx'

// The reader's result as a server draws it (docs/adr/0012-rsc-data-mode.md):
// what it comes to, the questions and claims it is made of, and how it came
// about - read as the reader and handed to the page, which goes on keeping
// them current. A claim's drawer reads for itself when it is opened.

export default async function MyResult({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return <MyResultPage />
  const batch = { params: { batchId } }
  const handed = await answersOf([
    keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
    keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
    keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
    keyed('getMyResult', batch, (client) => client.assessment.getMyResult(batch)),
    keyed('listMyCourses', batch, (client) => client.assessment.listMyCourses(batch)),
    readMyEntries(batchId),
    readScoreMoves(batchId),
  ])
  return (
    <QueryHydration {...handed}>
      <MyResultPage />
    </QueryHydration>
  )
}
