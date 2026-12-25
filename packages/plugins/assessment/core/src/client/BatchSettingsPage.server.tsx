import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf, settle } from '@qualy/web-rsc/queries'
import { batchIdOf, keyed, readBatch } from './batch/batch-reads.server.ts'
import { holdsStanding } from './batch/capabilities.ts'
import BatchSettingsPage from './BatchSettingsPage.tsx'

// The settings of a round as a server draws them
// (docs/adr/0012-rsc-data-mode.md): what stands beside the round itself, read
// for a reader the round says manages it, and handed to the page.

export default async function BatchSettings({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return <BatchSettingsPage />
  const subject = settle(await readBatch(batchId).exit)
  if (subject.kind !== 'answer' || !holdsStanding(subject.value.batch.capabilities, 'manage')) {
    return <BatchSettingsPage />
  }
  const batch = { params: { batchId } }
  const handed = await answersOf([
    keyed('getBatchSettings', batch, (client) => client.assessment.getBatchSettings(batch)),
  ])
  return (
    <QueryHydration {...handed}>
      <BatchSettingsPage />
    </QueryHydration>
  )
}
