import { Effect } from 'effect'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { firstScreen } from '@qualy/web-rsc/first-screen'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { settle } from '@qualy/web-rsc/queries'
import { stageFollowerSlot } from '../../surfaces.ts'
import { assessmentApi } from '../api.ts'
import { batchIdOf, keyed, readBatch } from '../batch/batch-reads.server.ts'
import { holdsStanding } from '../batch/capabilities.ts'
import StagesPage from './StagesPage.tsx'
import { StagesOutline } from './StagesOutline.tsx'

// The stages of a round as a server draws them (docs/adr/0012-rsc-data-mode.md):
// the plan, and the questions and groups a stage may be held to, for a reader
// the batch says manages it, handed to the page, which edits them from there.

/** what runs along with a stage stands under its bar from the first, and makes its line as tall as it is */
export const prefetch: SurfacePrefetch = async ({ manifest }) => ({
  slotReferences: (manifest.slots[stageFollowerSlot.key] ?? []).map(({ id }) => ({
    kind: 'slot' as const,
    slot: stageFollowerSlot.key,
    id,
  })),
})

/** the timelines a round without stages may begin with, as the page keeps them (phase/template-choices.tsx) */
const readTimelines = () => {
  const input = { query: { kind: 'timeline' } } as const
  const key = [...queryKeyOf('assessment', 'listTemplates', input), 'choices']
  return {
    key,
    exit: readApiExit(
      assessmentApi,
      (client) =>
        Effect.map(client.assessment.listTemplates(input), (page) => ({
          pages: [page],
          pageParams: [undefined],
        })),
      { key },
    ),
  }
}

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
        // only a round that has not begun may be without any
        ...(subject.value.batch.status === 'draft' ? [readTimelines()] : []),
      ],
    }
  })
}
