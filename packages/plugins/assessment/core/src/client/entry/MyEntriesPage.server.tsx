import { firstScreen } from '@qualy/web-rsc/first-screen'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { filingNoteSlot, ownClaimsNoteSlot, questionReadingSlot } from '../../surfaces.ts'
import { batchIdOf, keyed, namesRecord } from '../batch/batch-reads.server.ts'
import { readMyEntries } from './my-entries.server.ts'
import MyEntriesPage from './MyEntriesPage.tsx'
import { MineSkeleton } from '../mine/MineSkeleton.tsx'

// The reader's claims as a server draws them (docs/adr/0012-rsc-data-mode.md):
// the questions and how they group, what the round has already granted, every
// claim the reader filed and how far its review has got - read as the reader
// and handed to the page, which goes on keeping them current. A claim's
// drawer, the form and the record of what was done read for themselves when
// they are opened.

/** what other plugins say of somebody's claims comes with the page they stand on */
export const prefetch: SurfacePrefetch = async ({ manifest, params, url }) => {
  const batchId = batchIdOf(params)
  const itemId = url.searchParams.get('open') ?? ''
  // what is said of a question comes with the one that is open
  const reading = batchId !== undefined && namesRecord(itemId) ? [{ batchId, itemId }] : null
  const drawn = [
    { slot: ownClaimsNoteSlot, contexts: [] },
    { slot: filingNoteSlot, contexts: [] },
    ...(reading === null ? [] : [{ slot: questionReadingSlot, contexts: reading }]),
  ]
  return {
    slotReferences: drawn.flatMap(({ slot, contexts }) =>
      (manifest.slots[slot.key] ?? []).map(({ id }) => ({
        kind: 'slot' as const,
        slot: slot.key,
        id,
        contexts,
      })),
    ),
  }
}

export default function MyEntries({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  return firstScreen(<MineSkeleton />, async () => {
    const page = <MyEntriesPage />
    const batchId = batchIdOf(params)
    if (batchId === undefined) return { page }
    const batch = { params: { batchId } }
    return {
      page,
      reads: [
        keyed('getTimeline', batch, (client) => client.assessment.getTimeline(batch)),
        keyed('listItems', batch, (client) => client.assessment.listItems(batch)),
        keyed('listScoreGroups', batch, (client) => client.assessment.listScoreGroups(batch)),
        keyed('getMyResult', batch, (client) => client.assessment.getMyResult(batch)),
        keyed('listMyCourses', batch, (client) => client.assessment.listMyCourses(batch)),
        readMyEntries(batchId),
      ],
    }
  })
}
