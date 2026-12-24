import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { serverQueries, settle } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { publicationApi } from './api.ts'
import { mineRead } from './reads.ts'

export { default } from './RoundNotice.tsx'

const recordId = Schema.is(uuidInput)

/** what is on show, so the notice stands in the page from the first */
export const prefetch: SurfacePrefetch = async ({ params }) => {
  const batchId = params['batchId']
  if (!recordId(batchId)) return undefined
  const mine = mineRead(batchId)
  const key = queryKeyOf('assessmentPublication', 'listMyPublications', mine)
  const answer = settle(
    await readApiExit(
      publicationApi,
      (client) => client.assessmentPublication.listMyPublications(mine),
      { key },
    ),
  )
  if (answer.kind !== 'answer') return undefined
  const queries = serverQueries()
  queries.hold(key, answer.value)
  return { hydration: queries.dehydrated() }
}
