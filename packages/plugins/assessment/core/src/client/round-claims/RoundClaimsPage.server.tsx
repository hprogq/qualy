import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf, settle } from '@qualy/web-rsc/queries'
import { renderRequest } from '@qualy/web-rsc/request'
import { batchIdOf, keyed, readBatch } from '../batch/batch-reads.server.ts'
import { dayBegan, readableZone } from '../batch/calendar.ts'
import { holdsStanding } from '../batch/capabilities.ts'
import {
  claimsPlaceOf,
  claimsRead,
  contentsRead,
  fieldsRead,
  questionFindingsRead,
  roundActsRead,
  SPAN_BACK,
} from './reads.ts'
import RoundClaimsPage from './RoundClaimsPage.tsx'

// The claims of a round as a server draws them (docs/adr/0012-rsc-data-mode.md):
// how many there are of what, and the list the address names as its open tab
// reads it - for a reader the batch says reads every claim it covers, as the
// page asks only then - handed to the page, which goes on keeping it current.
// What is worth another look over the whole round marks the contents a moment
// later: working it out goes over every claim there is, and no first screen
// waits for that.

export default async function RoundClaims({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return <RoundClaimsPage />
  const subject = settle(await readBatch(batchId).exit)
  if (subject.kind !== 'answer' || !holdsStanding(subject.value.batch.capabilities, 'claims')) {
    return <RoundClaimsPage />
  }
  const request = renderRequest()
  const place = claimsPlaceOf((key) => request.url.searchParams.get(key))
  const batch = { params: { batchId } }
  const contents = contentsRead(batchId, place)
  const { itemId, span, tab, view } = place
  const since =
    span === null
      ? null
      : dayBegan(Date.now(), readableZone(subject.value.batch.timezone), SPAN_BACK[span])
  const listed = () => {
    if (view === 'acts') {
      const input = roundActsRead(batchId, place, since)
      return [keyed('listRoundActs', input, (client) => client.assessment.listRoundActs(input))]
    }
    if (itemId !== null && tab === 'fields') {
      const input = fieldsRead(batchId, itemId, place)
      return [keyed('listClaims', input, (client) => client.assessment.listClaims(input))]
    }
    const claims = claimsRead(batchId, place)
    const found = itemId === null ? null : questionFindingsRead(batchId, itemId, place)
    return [
      keyed('listClaims', claims, (client) => client.assessment.listClaims(claims)),
      ...(found === null || tab !== 'checks'
        ? []
        : [
            keyed('getQuestionFindings', found, (client) =>
              client.assessment.getQuestionFindings(found),
            ),
          ]),
    ]
  }
  const handed = await answersOf([
    keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
    keyed('getClaimContents', contents, (client) => client.assessment.getClaimContents(contents)),
    keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
    keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
    ...listed(),
  ])
  return (
    <QueryHydration {...handed}>
      <RoundClaimsPage />
    </QueryHydration>
  )
}
