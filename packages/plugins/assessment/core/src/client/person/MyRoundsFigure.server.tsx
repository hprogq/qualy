import { frameAnswers } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { assessmentApi } from '../api.ts'
import { LATEST, ownRoundsRead } from './reads.ts'

export { default } from './MyRoundsFigure.tsx'

// the part at the side of who the reader is asks for the same
export const prefetch: SurfacePrefetch = () => {
  const asked = ownRoundsRead(1, LATEST)
  const key = queryKeyOf('assessment', 'listMyBatches', asked)
  return frameAnswers([
    {
      key,
      exit: readApiExit(assessmentApi, (client) => client.assessment.listMyBatches(asked), {
        key,
      }),
    },
  ])
}
