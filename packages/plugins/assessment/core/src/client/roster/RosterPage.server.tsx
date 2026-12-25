import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf, settle } from '@qualy/web-rsc/queries'
import { renderRequest } from '@qualy/web-rsc/request'
import { batchIdOf, keyed, readBatch } from '../batch/batch-reads.server.ts'
import { holdsStanding } from '../batch/capabilities.ts'
import {
  besideRead,
  movedRead,
  peopleRead,
  personClaimsRead,
  removedRead,
  rosterPlaceOf,
} from './reads.ts'
import RosterPage from './RosterPage.tsx'

// The people of a round as a server draws them (docs/adr/0012-rsc-data-mode.md):
// the units they stand in, the list the address names, and whoever is open
// over it - for a reader the batch says opens accounts in it, as the page asks
// only then - handed to the page, which goes on keeping it current.

export default async function Roster({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return <RosterPage />
  const subject = settle(await readBatch(batchId).exit)
  if (subject.kind !== 'answer' || !holdsStanding(subject.value.batch.capabilities, 'results')) {
    return <RosterPage />
  }
  const { capabilities } = subject.value.batch
  const request = renderRequest()
  const place = rosterPlaceOf((key) => request.url.searchParams.get(key))
  const batch = { params: { batchId } }
  const beside = besideRead(batchId, place)
  const { tab, personId } = place
  const listed = () => {
    if (tab === 'changes') return []
    const people = peopleRead(batchId, place)
    const list = keyed('listRoster', people, (client) => client.assessment.listRoster(people))
    if (tab === 'moved' && capabilities.manage) {
      const moved = movedRead(batchId, place)
      return [
        list,
        keyed('listParticipantPlacements', moved, (client) =>
          client.assessment.listParticipantPlacements(moved),
        ),
      ]
    }
    if (tab === 'removed') {
      const removed = removedRead(batchId, place)
      return [
        list,
        keyed('listRemovedParticipants', removed, (client) =>
          client.assessment.listRemovedParticipants(removed),
        ),
      ]
    }
    return [list]
  }
  const open = () => {
    if (personId === null) return []
    const person = { params: { batchId, participantId: personId } }
    const claims = personClaimsRead(batchId, personId)
    return [
      keyed('getParticipant', person, (client) => client.assessment.getParticipant(person)),
      keyed('getParticipantResult', person, (client) =>
        client.assessment.getParticipantResult(person),
      ),
      keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
      keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
      // whoever only records reads the account, and none of the claims in it
      ...(holdsStanding(capabilities, 'claims')
        ? [keyed('listClaims', claims, (client) => client.assessment.listClaims(claims))]
        : []),
    ]
  }
  const handed = await answersOf([
    keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
    keyed('getRoster', batch, (client) => client.assessment.getRoster(batch)),
    keyed('countBesideRoster', beside, (client) => client.assessment.countBesideRoster(beside)),
    ...listed(),
    ...open(),
  ])
  return (
    <QueryHydration {...handed}>
      <RosterPage />
    </QueryHydration>
  )
}
