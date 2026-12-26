import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { frameAnswers } from '@qualy/web-rsc/queries'
import { batchIdOf, keyed } from '../batch/batch-reads.server.ts'
import { overviewReads } from '../overview-reads.ts'

// The rail's count of what waits on the reader, prepared by the server
// (docs/adr/0012-rsc-data-mode.md): the desk and the timetable, read once for
// the request under the keys the badge and the front page both read, so
// neither asks again. The rail is drawn with its count where that is known by
// then, and the count follows where it is not.

export { default } from './DeskBadge.tsx'

export const prefetch: SurfacePrefetch = async ({ params }) => {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return undefined
  const reads = overviewReads(batchId)
  return frameAnswers([
    keyed('getMyOverview', reads.overview, (client) =>
      client.assessment.getMyOverview(reads.overview),
    ),
    keyed('getTimeline', reads.timeline, (client) => client.assessment.getTimeline(reads.timeline)),
  ])
}
