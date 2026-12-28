import { frameAnswers } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { namesRecord, questionAnswers } from '../read.server.ts'

export { default } from './QuestionBasis.tsx'

/** a part that was asked for only once it stood there would push down whatever is under it */
export const prefetch: SurfacePrefetch = async ({ params, url }) => {
  const batchId = params['batchId']
  if (!namesRecord(batchId) || !namesRecord(url.searchParams.get('question'))) return undefined
  return frameAnswers(questionAnswers(batchId))
}
