import { Effect } from 'effect'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf, settle } from '@qualy/web-rsc/queries'
import { assessmentApi } from '../api.ts'
import { batchIdOf, keyed, readBatch } from '../batch/batch-reads.server.ts'
import { dayBegan, readableZone } from '../batch/calendar.ts'
import { actsRead, askedRead, deskPlaceOf, queueRead } from './desk/reads.ts'
import { DAYS_BACK } from './desk/spans.ts'
import ReviewInboxPage from './ReviewInboxPage.tsx'

// A reviewer's work as a server draws it (docs/adr/0012-rsc-data-mode.md):
// how much of what there is, and the list the address names - what waits for
// the reader, what they wait for, or what they have done - read only for a
// reader the batch says reviews here, as the page asks only then, and handed
// to the page, which goes on keeping it current.

/** the first page of the record of acts, as the page's own list keeps it (desk/use-desk.ts) */
const readActs = (input: ReturnType<typeof actsRead>) => {
  const key = [...queryKeyOf('assessment', 'listReviewActs', input), 'pages']
  return {
    key,
    exit: readApiExit(
      assessmentApi,
      (client) =>
        Effect.map(client.assessment.listReviewActs(input), (page) => ({
          pages: [page],
          pageParams: [null],
        })),
      { key },
    ),
  }
}

export default async function ReviewInbox({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return <ReviewInboxPage />
  const subject = settle(await readBatch(batchId).exit)
  if (subject.kind !== 'answer' || !subject.value.batch.capabilities.review) {
    return <ReviewInboxPage />
  }
  const request = renderRequest()
  const place = deskPlaceOf((key) => request.url.searchParams.get(key))
  const batch = { params: { batchId } }
  const { span } = place.acts
  const since =
    span === null
      ? null
      : dayBegan(Date.now(), readableZone(subject.value.batch.timezone), DAYS_BACK[span])
  const queue = queueRead(batchId, place)
  const asked = askedRead(batchId, place)
  const handed = await answersOf([
    keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
    keyed('getReviewDesk', batch, (client) => client.assessment.getReviewDesk(batch)),
    keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
    keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
    place.view === 'waiting'
      ? keyed('listReviewQueue', queue, (client) => client.assessment.listReviewQueue(queue))
      : place.view === 'asked'
        ? keyed('listAwaitingSupplements', asked, (client) =>
            client.assessment.listAwaitingSupplements(asked),
          )
        : readActs(actsRead(batchId, place, since)),
  ])
  return (
    <QueryHydration {...handed}>
      <ReviewInboxPage />
    </QueryHydration>
  )
}
