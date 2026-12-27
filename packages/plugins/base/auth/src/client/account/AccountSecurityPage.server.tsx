import { answersOf } from '@qualy/web-rsc/queries'
import { readsOf } from '@qualy/web-rsc/reads'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { authApi } from '../api.ts'
import { selfRead, waysRead } from './own.server.ts'
import { LATEST, signInsRead } from './reads.ts'

export { default } from './AccountSecurityPage.tsx'

const reads = readsOf(authApi, 'self')

export const prefetch: SurfacePrefetch = async () => {
  const latest = signInsRead(1, LATEST)
  const devices = { query: {} }
  const { state, coming } = await answersOf([
    selfRead(),
    waysRead(),
    reads.one('listSelfSignIns', latest, (client) => client.self.listSelfSignIns(latest)),
    reads.pages('listSelfSessions', devices, 'infinite', (client) =>
      client.self.listSelfSessions(devices),
    ),
  ])
  return { hydration: state, coming }
}
