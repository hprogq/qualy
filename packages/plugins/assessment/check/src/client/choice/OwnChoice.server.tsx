import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { frameAnswers } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { checkApi } from '../api.ts'

export { default } from './OwnChoice.tsx'

/** what they said comes with their claims: the line that says it stands above them from the first */
export const prefetch: SurfacePrefetch = async ({ params }) => {
  const batchId = params['batchId']
  if (!Schema.is(uuidInput)(batchId)) return undefined
  const round = { params: { batchId } }
  const key = queryKeyOf('assessmentCheck', 'getCheckChoice', round)
  return frameAnswers([
    {
      key,
      exit: readApiExit(checkApi, (client) => client.assessmentCheck.getCheckChoice(round), {
        key,
      }),
    },
  ])
}
