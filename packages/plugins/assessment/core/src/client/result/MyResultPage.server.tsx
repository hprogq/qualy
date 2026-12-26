import { firstScreen } from '@qualy/web-rsc/first-screen'
import { batchIdOf, keyed } from '../batch/batch-reads.server.ts'
import { readMyEntries } from '../entry/my-entries.server.ts'
import { readScoreMoves } from '../score/score-moves.server.ts'
import MyResultPage from './MyResultPage.tsx'
import { ScoreSkeleton } from '../score/ScoreSkeleton.tsx'

// The reader's result as a server draws it (docs/adr/0012-rsc-data-mode.md):
// what it comes to, the questions and claims it is made of, and how it came
// about - read as the reader and handed to the page, which goes on keeping
// them current. A claim's drawer reads for itself when it is opened.

export default function MyResult({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  return firstScreen(<ScoreSkeleton />, async () => {
    const page = <MyResultPage />
    const batchId = batchIdOf(params)
    if (batchId === undefined) return { page }
    const batch = { params: { batchId } }
    return {
      page,
      reads: [
        keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
        keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
        keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
        keyed('getMyResult', batch, (client) => client.assessment.getMyResult(batch)),
        keyed('listMyCourses', batch, (client) => client.assessment.listMyCourses(batch)),
        readMyEntries(batchId),
        readScoreMoves(batchId),
      ],
    }
  })
}
