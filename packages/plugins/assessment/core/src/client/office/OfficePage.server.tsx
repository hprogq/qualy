import { firstScreen } from '@qualy/web-rsc/first-screen'
import { settle } from '@qualy/web-rsc/queries'
import { renderRequest } from '@qualy/web-rsc/request'
import { batchIdOf, keyed, readBatch } from '../batch/batch-reads.server.ts'
import OfficePage from './OfficePage.tsx'
import { OfficeOutline } from './OfficeOutline.tsx'
import { countsRead, officePlaceOf, recordsRead, revokedRead, unrecordedRead } from './reads.ts'

// What the office records in a round as a server draws it
// (docs/adr/0012-rsc-data-mode.md): how far each question has got, and the
// list the address names - for a reader the batch says records in it, as the
// page asks only then - handed to the page, which goes on keeping it current.

export default function Office({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const place = officePlaceOf((key) => renderRequest().url.searchParams.get(key))
  return firstScreen(<OfficeOutline place={place} />, async () => {
    const page = <OfficePage />
    const batchId = batchIdOf(params)
    if (batchId === undefined) return { page }
    const subject = settle(await readBatch(batchId).exit)
    if (subject.kind !== 'answer' || !subject.value.batch.capabilities.record) return { page }
    const batch = { params: { batchId } }
    const listed = () => {
      // each time something was done is read a page after another, and begins in the browser
      if (place.view === 'acts') return []
      const counts = countsRead(batchId, place)
      const records = recordsRead(batchId, place)
      const lists = [
        keyed('countBesideRecords', counts, (client) =>
          client.assessment.countBesideRecords(counts),
        ),
        keyed('listOfficeRecords', records, (client) =>
          client.assessment.listOfficeRecords(records),
        ),
      ]
      if (place.tab === 'open' && place.itemId !== null) {
        const open = unrecordedRead(batchId, place.itemId, place)
        return [
          ...lists,
          keyed('listUnrecorded', open, (client) => client.assessment.listUnrecorded(open)),
        ]
      }
      if (place.tab === 'revoked') {
        const revoked = revokedRead(batchId, place)
        return [
          ...lists,
          keyed('listRevokedRecords', revoked, (client) =>
            client.assessment.listRevokedRecords(revoked),
          ),
        ]
      }
      return lists
    }
    return {
      page,
      reads: [
        keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
        keyed('getOfficeContents', batch, (client) => client.assessment.getOfficeContents(batch)),
        keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
        keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
        ...listed(),
      ],
    }
  })
}
