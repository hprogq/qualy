import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { frameAnswers } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { publicationApi } from './api.ts'
import { followingRead } from './reads.ts'

export { default } from './StageFollower.tsx'

const recordId = Schema.is(uuidInput)

/** what runs along with the stages, so the chart has room for it from the first */
export const prefetch: SurfacePrefetch = async ({ params }) => {
  const batchId = params['batchId']
  if (!recordId(batchId)) return undefined
  const following = followingRead(batchId)
  const key = queryKeyOf('assessmentPublication', 'listFollowing', following)
  return frameAnswers([
    {
      key,
      exit: readApiExit(
        publicationApi,
        (client) => client.assessmentPublication.listFollowing(following),
        { key },
      ),
    },
  ])
}
