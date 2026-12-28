import { frameAnswers } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { directoryApi } from '../api.ts'
import { recordsRead } from './reads.ts'

export { default } from './RecordsFigure.tsx'

export const prefetch: SurfacePrefetch = () => {
  const read = recordsRead(1)
  const key = queryKeyOf('directory', 'listUserImports', read)
  return frameAnswers([
    {
      key,
      exit: readApiExit(directoryApi, (client) => client.directory.listUserImports(read), { key }),
    },
  ])
}
