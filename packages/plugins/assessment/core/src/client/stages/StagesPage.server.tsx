import { firstScreen } from '@qualy/web-rsc/first-screen'
import { settle } from '@qualy/web-rsc/queries'
import { batchIdOf, keyed, readBatch } from '../batch/batch-reads.server.ts'
import { holdsStanding } from '../batch/capabilities.ts'
import StagesPage from './StagesPage.tsx'
import { StagesOutline } from './StagesOutline.tsx'

// The stages of a round as a server draws them (docs/adr/0012-rsc-data-mode.md):
// the plan, and the questions and groups a stage may be held to, for a reader
// the batch says manages it, handed to the page, which edits them from there.

export default function Stages({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  return firstScreen(<StagesOutline />, async () => {
    const page = <StagesPage />
    const batchId = batchIdOf(params)
    if (batchId === undefined) return { page }
    const subject = settle(await readBatch(batchId).exit)
    if (subject.kind !== 'answer' || !holdsStanding(subject.value.batch.capabilities, 'manage')) {
      return { page }
    }
    const batch = { params: { batchId } }
    return {
      page,
      reads: [
        keyed('getPhases', batch, (client) => client.assessment.getPhases(batch)),
        keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
        keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
      ],
    }
  })
}
