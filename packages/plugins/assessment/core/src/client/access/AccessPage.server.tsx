import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf, settle } from '@qualy/web-rsc/queries'
import { renderRequest } from '@qualy/web-rsc/request'
import { batchIdOf, keyed, readBatch } from '../batch/batch-reads.server.ts'
import { holdsStanding } from '../batch/capabilities.ts'
import AccessPage from './AccessPage.tsx'
import {
  changesRead,
  contentsRead,
  dutiesRead,
  numberedRead,
  peopleRead,
  staffPlaceOf,
  temporaryRead,
} from './reads.ts'

// The staff of a round as a server draws it (docs/adr/0012-rsc-data-mode.md):
// the units, the list the address names and whoever is open over it - for a
// reader the batch says runs it, as the page asks only then - handed to the
// page, which goes on keeping it current.
export default async function Access({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return <AccessPage />
  const subject = settle(await readBatch(batchId).exit)
  if (subject.kind !== 'answer' || !holdsStanding(subject.value.batch.capabilities, 'manage')) {
    return <AccessPage />
  }
  const request = renderRequest()
  const place = staffPlaceOf((key) => request.url.searchParams.get(key))
  const batch = { params: { batchId } }
  const contents = contentsRead(batchId, place)
  const listed = () => {
    switch (place.tab) {
      case 'people': {
        if (place.numbers.length > 0) {
          const people = numberedRead(batchId, place)
          return [
            keyed('findAccessPeople', people, (client) =>
              client.assessment.findAccessPeople(people),
            ),
          ]
        }
        const people = peopleRead(batchId, place)
        return [
          keyed('listAccessPeople', people, (client) => client.assessment.listAccessPeople(people)),
        ]
      }
      case 'changes': {
        const changes = changesRead(batchId, place)
        return [
          keyed('listAccessChanges', changes, (client) =>
            client.assessment.listAccessChanges(changes),
          ),
        ]
      }
      case 'temporary': {
        const temporary = temporaryRead(batchId, place)
        return [
          keyed('listTemporaryAccess', temporary, (client) =>
            client.assessment.listTemporaryAccess(temporary),
          ),
        ]
      }
      case 'duties': {
        const duties = dutiesRead(batchId, place)
        return [keyed('listDuties', duties, (client) => client.assessment.listDuties(duties))]
      }
      default:
        // the record is read page by page, which a server does not begin
        return []
    }
  }
  const open = () => {
    const { opened } = place
    if (opened?.kind === 'person') {
      const person = { params: { batchId, userId: opened.id } }
      return [
        keyed('getAccessPerson', person, (client) => client.assessment.getAccessPerson(person)),
      ]
    }
    if (opened?.kind === 'duty') {
      const duty = { params: { batchId, dutyId: opened.id } }
      return [keyed('getDuty', duty, (client) => client.assessment.getDuty(duty))]
    }
    return []
  }
  const handed = await answersOf([
    keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
    keyed('getAccess', contents, (client) => client.assessment.getAccess(contents)),
    ...listed(),
    ...open(),
  ])
  return (
    <QueryHydration {...handed}>
      <AccessPage />
    </QueryHydration>
  )
}
