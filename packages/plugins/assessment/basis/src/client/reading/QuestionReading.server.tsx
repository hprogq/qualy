import type { QuestionReadingContext } from '@qualy/plugin-assessment/surfaces'
import { frameAnswers } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { readingAnswer } from '../read.server.ts'

export { default } from './QuestionReading.tsx'

/** for the question that is open, which the page says: whoever draws the slot has it in the address */
export const prefetch: SurfacePrefetch = async ({ contexts = [] }) => {
  const [context] = contexts as readonly Pick<QuestionReadingContext, 'itemId'>[]
  return context === undefined ? undefined : frameAnswers([readingAnswer(context.itemId)])
}
