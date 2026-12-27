import { Schema } from 'effect'
import { pageNumber } from '@qualy/api-kit/schema'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { batchListQuery } from '../api/batches.ts'
import { keyed } from './batch/batch-reads.server.ts'
import { batchListRead, batchStandingRead, batchStatusOf } from './batch-list-reads.ts'

export { default } from './BatchListPage.tsx'

const validQuery = Schema.is(batchListQuery)

export const prefetch: SurfacePrefetch = async ({ url }) => {
  const query = url.searchParams
  const list = batchListRead(
    query.get('q') ?? '',
    batchStatusOf(query.get('status')),
    pageNumber(query.get('page') ?? undefined),
  )
  // A malformed address stays a page the browser can edit, with its own
  // query error, instead of aborting the whole document during prefetch.
  if (!validQuery(list.query)) return undefined
  const { state, coming } = await answersOf([
    keyed('listBatches', list, (client) => client.assessment.listBatches(list)),
    keyed('listMyStanding', batchStandingRead, (client) =>
      client.assessment.listMyStanding(batchStandingRead),
    ),
  ])
  return { hydration: state, coming }
}
