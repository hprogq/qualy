import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { authApi } from '../api.ts'
import { ATTEMPTS } from '../records/attempts.ts'
import AccountActivityPage from './AccountActivityPage.tsx'
import { changesRead, signInsRead } from './reads.ts'

export default async function AccountActivity() {
  const changes = renderRequest().url.searchParams.get('tab') === 'changes'
  const asked = changes ? changesRead(1, ATTEMPTS) : signInsRead(1, ATTEMPTS)
  const key = queryKeyOf('self', changes ? 'listSelfAccountChanges' : 'listSelfSignIns', asked)
  const handed = await answersOf([
    {
      key,
      exit: changes
        ? readApiExit(authApi, (client) => client.self.listSelfAccountChanges(asked), { key })
        : readApiExit(authApi, (client) => client.self.listSelfSignIns(asked), { key }),
    },
  ])
  return (
    <QueryHydration {...handed}>
      <AccountActivityPage />
    </QueryHydration>
  )
}
