import type { QueryKey } from '@tanstack/react-query'
import type { Exit } from 'effect'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { serverQueries, settle } from '@qualy/web-rsc/queries'
import { batchIdOf, keyed } from '../batch/batch-reads.server.ts'
import { overviewReads } from '../overview-reads.ts'

// The rail's count of what waits on the reader, prepared by the server
// (docs/adr/0012-rsc-data-mode.md): the desk and the timetable, read once for
// the request under the keys the badge and the front page both read, so the
// rail is drawn with its count and neither asks again. What an administrator
// has to mend is asked for by the page: counting it takes longer than drawing
// the rail should wait.

export { default } from './DeskBadge.tsx'

export const prefetch: SurfacePrefetch = async ({ params }) => {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return undefined
  const reads = overviewReads(batchId)
  const queries = serverQueries()
  const hold = async <A, E>({ key, exit }: { key: QueryKey; exit: Promise<Exit.Exit<A, E>> }) => {
    const read = settle(await exit)
    if (read.kind === 'answer') queries.hold(key, read.value)
  }
  await Promise.all([
    hold(
      keyed('getMyOverview', reads.overview, (client) =>
        client.assessment.getMyOverview(reads.overview),
      ),
    ),
    hold(
      keyed('getTimeline', reads.timeline, (client) =>
        client.assessment.getTimeline(reads.timeline),
      ),
    ),
  ])
  return { hydration: queries.dehydrated() }
}
