import { answersOf } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { authApi } from '../api.ts'
import { selfRead, waysRead } from './own.server.ts'
import { LATEST, signInsRead } from './reads.ts'

export { default } from './AccountSecurityPage.tsx'

export const prefetch: SurfacePrefetch = async () => {
  const latest = signInsRead(1, LATEST)
  const key = queryKeyOf('self', 'listSelfSignIns', latest)
  const { state, coming } = await answersOf([
    selfRead(),
    waysRead(),
    { key, exit: readApiExit(authApi, (client) => client.self.listSelfSignIns(latest), { key }) },
  ])
  return { hydration: state, coming }
}
