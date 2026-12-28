import { frameAnswers } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { namesRecord, pointsAnswer } from '../read.server.ts'

export { default } from './RoundPointsFigure.tsx'

export const prefetch: SurfacePrefetch = async ({ params }) => {
  const batchId = params['batchId']
  return namesRecord(batchId) ? frameAnswers([pointsAnswer(batchId)]) : undefined
}
