import { firstScreen } from '@qualy/web-rsc/first-screen'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { settle } from '@qualy/web-rsc/queries'
import { roundNoticeSlot, type RoundNoticeContext } from '../surfaces.ts'
import { overviewReads } from './overview-reads.ts'
import { adminAlertReads, owesAdministration } from './batch/admin-alert-reads.ts'
import { batchIdOf, keyed, readBatch } from './batch/batch-reads.server.ts'
import NoteMarkdown from './batch/NoteMarkdown.tsx'
import BatchOverviewPage from './BatchOverviewPage.tsx'
import { OverviewOutline } from './desk/OverviewOutline.tsx'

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
// show - is the workspace's own to prepare (batch/RoundHead.server.tsx),
// and every read both ask for is made once for the request.

/** what other plugins tell somebody opening the round comes with the page, over the desk */
export const prefetch: SurfacePrefetch = async ({ params, manifest }) => {
  const batchId = batchIdOf(params)
  const items = manifest.slots[roundNoticeSlot.key] ?? []
  if (batchId === undefined || items.length === 0) return undefined
  const subject = settle(await readBatch(batchId).exit)
  if (subject.kind !== 'answer') return undefined
  // as the desk draws them: told whose round it is, none reads what is not for the reader
  const { personal, manage } = subject.value.batch.capabilities
  const context: RoundNoticeContext = { batchId, personal, manage }
  return {
    slotReferences: items.map(({ id }) => ({
      kind: 'slot' as const,
      slot: roundNoticeSlot.key,
      id,
      contexts: [context],
    })),
  }
}

export default function BatchOverview({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  return firstScreen(<OverviewOutline />, async () => {
    const batchId = batchIdOf(params)
    // an address that cannot name a batch is the page's to say so
    if (batchId === undefined) return { page: <BatchOverviewPage /> }
    const subject = await readBatch(batchId).exit.then(settle)
    // a batch that is not there is the workspace's to say, and it has
    if (subject.kind !== 'answer') return { page: <BatchOverviewPage /> }
    const { batch } = subject.value
    const reads = overviewReads(batchId)
    const owed = adminAlertReads(batchId)
    const text = batch.descriptionMd?.trim() ?? ''
    return {
      page: (
        <BatchOverviewPage
          {...(text === '' ? {} : { drawnNote: { text, drawn: <NoteMarkdown text={text} /> } })}
        />
      ),
      // only what the page is going to ask: each half is somebody's who has it
      reads: [
        keyed('getTimeline', reads.timeline, (client) =>
          client.assessment.getTimeline(reads.timeline),
        ),
        keyed('getMyOverview', reads.overview, (client) =>
          client.assessment.getMyOverview(reads.overview),
        ),
        // a round that has not begun is told by what it still lacks
        ...(batch.capabilities.manage && batch.status === 'draft'
          ? [
              keyed('listItems', { params: { batchId } }, (client) =>
                client.assessment.listItems({ params: { batchId } }),
              ),
            ]
          : []),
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
        // what the round owes its administrators stands among what waits on them
        ...(owesAdministration(batch)
          ? [
              keyed('reviewAlerts', owed.alerts, (client) =>
                client.assessment.reviewAlerts(owed.alerts),
              ),
              keyed('countBesideRoster', owed.roster, (client) =>
                client.assessment.countBesideRoster(owed.roster),
              ),
              keyed('countAccess', owed.access, (client) =>
                client.assessment.countAccess(owed.access),
              ),
            ]
          : []),
      ],
    }
  })
}
