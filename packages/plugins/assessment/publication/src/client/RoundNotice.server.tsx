import type { RoundNoticeContext } from '@qualy/plugin-assessment/surfaces'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { frameAnswers } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { publicationApi } from './api.ts'
import { mineRead } from './reads.ts'

export { default } from './RoundNotice.tsx'

/** what is on show, so the notice stands in the page from the first; for one of the round's people */
export const prefetch: SurfacePrefetch = async ({ contexts = [] }) => {
  const [context] = contexts as readonly RoundNoticeContext[]
  if (context?.personal !== true) return undefined
  const { batchId } = context
  const mine = mineRead(batchId)
  const key = queryKeyOf('assessmentPublication', 'listMyPublications', mine)
  return frameAnswers([
    {
      key,
      exit: readApiExit(
        publicationApi,
        (client) => client.assessmentPublication.listMyPublications(mine),
        { key },
      ),
    },
  ])
}
