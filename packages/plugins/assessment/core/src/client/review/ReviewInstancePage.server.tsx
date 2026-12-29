import { firstScreen } from '@qualy/web-rsc/first-screen'
import { renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { settle } from '@qualy/web-rsc/queries'
import { reviewBasisSlot } from '../../surfaces.ts'
import { batchIdOf, keyed, keyedAs, namesRecord, readBatch } from '../batch/batch-reads.server.ts'
import { firstOthers } from './bench/others-read.ts'
import { RUN_ROWS } from './bench/run-rows.ts'
import { askedKey, openingValues, previewKey } from './decide/opening.ts'
import { runRead } from './desk/run.ts'
import ReviewInstancePage from './ReviewInstancePage.tsx'
import { BenchOutline } from './bench/BenchOutline.tsx'

// One claim on the bench as a server draws it (docs/adr/0012-rsc-data-mode.md):
// the round the address names, the claim's own story, what else its person
// handed in, and the stretch of the run it stands in - read for a reader the
// batch says reviews here, as the page reads them, and handed to the page,
// which goes on keeping them current. What a window opens reads for itself.

/** what other plugins keep of what a claim is judged by comes with the claim */
export const prefetch: SurfacePrefetch = async ({ manifest }) => ({
  slotReferences: (manifest.slots[reviewBasisSlot.key] ?? []).map(({ id }) => ({
    kind: 'slot' as const,
    slot: reviewBasisSlot.key,
    id,
  })),
})

export default function ReviewInstance({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  return firstScreen(<BenchOutline />, async () => {
    const page = <ReviewInstancePage />
    const batchId = batchIdOf(params)
    const instanceId = params['instanceId'] ?? ''
    // an address that cannot name a round is the page's to say so
    if (batchId === undefined || !namesRecord(instanceId)) return { page }
    const subject = settle(await readBatch(batchId).exit)
    if (subject.kind !== 'answer' || !subject.value.batch.capabilities.review) {
      return { page }
    }
    const batch = { params: { batchId } }
    const round = { params: { instanceId } }
    // nothing decided yet in a sitting that begins here: nothing to leave out
    const run = runRead(batchId, renderRequest().url.searchParams.get('run') ?? '', {
      focus: instanceId,
      exclude: [],
      limit: RUN_ROWS,
    })
    const others = firstOthers(instanceId)
    const read = keyed('getReviewInstance', round, (client) =>
      client.assessment.getReviewInstance(round),
    )
    // the claim's story is asked for by the claim, which the round names
    const opened = settle(await read.exit)
    const claim =
      opened.kind === 'answer' ? { params: { entryId: opened.value.review.entryId } } : undefined
    // whoever decides finds what it comes to beside it, and what it takes to
    // say so again at the first change
    const review = opened.kind === 'answer' ? opened.value.review : undefined
    const values = review?.capabilities.canDecide === true ? openingValues(review) : null
    return {
      page,
      reads: [
        ...(values === null
          ? []
          : [
              keyedAs(previewKey(instanceId, askedKey(values)), (client) =>
                client.assessment.previewDetermination({ ...round, payload: { values } }),
              ),
            ]),
        ...(review?.capabilities.canDecide === true && review.recognitionForm !== null
          ? [keyed('getReviewRule', round, (client) => client.assessment.getReviewRule(round))]
          : []),
        read,
        keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
        keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
        keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
        keyed('listReviewQueue', run, (client) => client.assessment.listReviewQueue(run)),
        keyed('listOtherClaims', others, (client) => client.assessment.listOtherClaims(others)),
        // what somebody who looked at the material before has to say stands
        // beside the fields it is about: later, it would push them about
        ...(review == null || review.context === null
          ? []
          : [
              keyed('getReviewAdvice', round, (client) => client.assessment.getReviewAdvice(round)),
            ]),
        ...(claim === undefined
          ? []
          : [
              keyed('getEntryHistory', claim, (client) => client.assessment.getEntryHistory(claim)),
            ]),
      ],
    }
  })
}
