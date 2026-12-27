import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { authApi } from '../api.ts'
import UserTypesPage from './UserTypesPage.tsx'

// The kinds of people as a server draws them (docs/adr/0012-rsc-data-mode.md):
// their rules are the whole of the page.

export default async function UserTypes() {
  const key = queryKeyOf('identity', 'getUserTypeRules', undefined)
  const handed = await answersOf([
    { key, exit: readApiExit(authApi, (client) => client.identity.getUserTypeRules(), { key }) },
  ])
  return (
    <QueryHydration {...handed}>
      <UserTypesPage />
    </QueryHydration>
  )
}
