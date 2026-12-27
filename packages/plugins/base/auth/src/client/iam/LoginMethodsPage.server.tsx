import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { authApi } from '../api.ts'
import LoginMethodsPage from './LoginMethodsPage.tsx'

// The ways into the workspace as a server draws them
// (docs/adr/0012-rsc-data-mode.md): all of them, whom they take, how they have
// been used on the reader's own calendar, and the one that is open.

const names = Schema.is(uuidInput)

export default async function LoginMethods() {
  const request = renderRequest()
  const providerId = request.url.searchParams.get('provider') ?? ''
  const zone = request.zone ?? 'UTC'
  const used = { query: { zone } }
  const keys = {
    doors: queryKeyOf('identity', 'listAuthProviders', undefined),
    kinds: queryKeyOf('identity', 'listAuthProviderKinds', undefined),
    types: queryKeyOf('identity', 'listUserTypes', undefined),
    used: queryKeyOf('identity', 'getAuthProviderActivity', used),
  }
  const one = () => {
    const read = { params: { providerId } }
    const key = queryKeyOf('identity', 'getAuthProvider', read)
    return {
      key,
      exit: readApiExit(authApi, (client) => client.identity.getAuthProvider(read), { key }),
    }
  }
  const handed = await answersOf([
    {
      key: keys.doors,
      exit: readApiExit(authApi, (client) => client.identity.listAuthProviders(), {
        key: keys.doors,
      }),
    },
    {
      key: keys.kinds,
      exit: readApiExit(authApi, (client) => client.identity.listAuthProviderKinds(), {
        key: keys.kinds,
      }),
    },
    {
      key: keys.types,
      exit: readApiExit(authApi, (client) => client.identity.listUserTypes(), { key: keys.types }),
    },
    {
      key: keys.used,
      exit: readApiExit(authApi, (client) => client.identity.getAuthProviderActivity(used), {
        key: keys.used,
      }),
    },
    ...(names(providerId) ? [one()] : []),
  ])
  return (
    <QueryHydration {...handed}>
      <LoginMethodsPage />
    </QueryHydration>
  )
}
