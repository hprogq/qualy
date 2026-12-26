import { firstScreen } from '@qualy/web-rsc/first-screen'
import { settle } from '@qualy/web-rsc/queries'
import { batchIdOf, keyed, readBatch } from './batch/batch-reads.server.ts'
import { holdsStanding } from './batch/capabilities.ts'
import BatchSettingsPage from './BatchSettingsPage.tsx'
import { SettingsOutline } from './settings/SettingsOutline.tsx'

// The settings of a round as a server draws them
// (docs/adr/0012-rsc-data-mode.md): what stands beside the round itself, read
// for a reader the round says manages it, and handed to the page.

export default function BatchSettings({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  return firstScreen(<SettingsOutline />, async () => {
    const page = <BatchSettingsPage />
    const batchId = batchIdOf(params)
    if (batchId === undefined) return { page }
    const subject = settle(await readBatch(batchId).exit)
    if (subject.kind !== 'answer' || !holdsStanding(subject.value.batch.capabilities, 'manage')) {
      return { page }
    }
    const batch = { params: { batchId } }
    return {
      page,
      reads: [
        keyed('getBatchSettings', batch, (client) => client.assessment.getBatchSettings(batch)),
      ],
    }
  })
}
