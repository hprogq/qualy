import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { answersOf, settle } from '@qualy/web-rsc/queries'
import { roundNoticeSlot } from '../surfaces.ts'
import { overviewReads } from './overview-reads.ts'
import { batchIdOf, keyed, readBatch } from './batch/batch-reads.server.ts'
import NoteMarkdown from './batch/NoteMarkdown.tsx'
import BatchOverviewPage from './BatchOverviewPage.tsx'

// The round's front page as a server draws it (docs/adr/0012-rsc-data-mode.md).
//
// Two kinds of content, owned two ways. What the server alone shows - the
// batch's note, drawn from its markup here, so neither the renderer nor the
// parser goes to the browser - is drawn here and handed to the page as
// elements. What the page keeps working with - the reader's desk and what
// happened lately, which the batch's live channel refreshes - stays the
// page's queries, handed the answers this request read so the html carries
// them and the page does not ask again while they are fresh.
//
// The workspace around the page - the batch, its stages, what the rail may
// show - is the workspace's own to prepare (batch/BatchContextBar.server.tsx),
// and every read both ask for is made once for the request.

/** what other plugins tell somebody opening the round comes with the page, over the desk */
export const prefetch: SurfacePrefetch = async ({ manifest }) => ({
  slotReferences: (manifest.slots[roundNoticeSlot.key] ?? []).map(({ id }) => ({
    kind: 'slot' as const,
    slot: roundNoticeSlot.key,
    id,
  })),
})

export default async function BatchOverview({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = batchIdOf(params)
  // an address that cannot name a batch is the page's to say so
  if (batchId === undefined) return <BatchOverviewPage />
  const subject = await readBatch(batchId).exit.then(settle)
  // a batch that is not there is the workspace's to say, and it has
  if (subject.kind !== 'answer') return <BatchOverviewPage />
  const { batch } = subject.value
  const reads = overviewReads(batchId)
  // only what the page is going to ask: each half is somebody's who has it
  const handed = await answersOf([
    keyed('getTimeline', reads.timeline, (client) => client.assessment.getTimeline(reads.timeline)),
    keyed('getMyOverview', reads.overview, (client) =>
      client.assessment.getMyOverview(reads.overview),
    ),
    ...(batch.capabilities.personal
      ? [
          keyed('listMyActivity', reads.news, (client) =>
            client.assessment.listMyActivity(reads.news),
          ),
          keyed('getMyResult', reads.result, (client) =>
            client.assessment.getMyResult(reads.result),
          ),
        ]
      : []),
    ...(batch.capabilities.review
      ? [
          keyed('listMyActivity', reads.judged, (client) =>
            client.assessment.listMyActivity(reads.judged),
          ),
        ]
      : []),
  ])
  const text = batch.descriptionMd?.trim() ?? ''
  return (
    <QueryHydration {...handed}>
      <BatchOverviewPage
        {...(text === '' ? {} : { drawnNote: { text, drawn: <NoteMarkdown text={text} /> } })}
      />
    </QueryHydration>
  )
}
