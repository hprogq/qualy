import { frameAnswers } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { claimAnswer, namesRecord } from '../read.server.ts'

export { default } from './ClaimBasis.tsx'

export const prefetch: SurfacePrefetch = async ({ params }) => {
  const instanceId = params['instanceId']
  return namesRecord(instanceId) ? frameAnswers([claimAnswer(instanceId)]) : undefined
}
