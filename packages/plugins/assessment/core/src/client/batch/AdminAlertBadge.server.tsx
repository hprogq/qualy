import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { frameAnswers, settle } from '@qualy/web-rsc/queries'
import { adminAlertReads, owesAdministration } from './admin-alert-reads.ts'
import { batchIdOf, keyed, readBatch } from './batch-reads.server.ts'

// What the batch owes its administrators, prepared by the server
// (docs/adr/0012-rsc-data-mode.md) for the dots beside the rail's entries
// and the overview's desk, which read the same counts: asked only of a
// reader the batch says administers it, and once for the request. Counting it
// takes longer than drawing the rail should wait: what is not known when the
// html goes follows it.

export { default } from './AdminAlertBadge.tsx'

export const prefetch: SurfacePrefetch = async ({ params }) => {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return undefined
  const subject = settle(await readBatch(batchId).exit)
  if (subject.kind !== 'answer' || !owesAdministration(subject.value.batch)) return undefined
  const owed = adminAlertReads(batchId)
  return frameAnswers([
    keyed('reviewAlerts', owed.alerts, (client) => client.assessment.reviewAlerts(owed.alerts)),
    keyed('countBesideRoster', owed.roster, (client) =>
      client.assessment.countBesideRoster(owed.roster),
    ),
    keyed('countAccess', owed.access, (client) => client.assessment.countAccess(owed.access)),
  ])
}
