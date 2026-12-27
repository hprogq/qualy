import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { accessApi } from './api.ts'
import { holdersRead, permissionsRead } from './roles/reads.ts'
import RolesPage from './RolesPage.tsx'

// The roles as a server draws them (docs/adr/0012-rsc-data-mode.md): what
// every one of them is and what a role may be made of, and the first of the
// people who hold the one that is open.

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export default async function Roles() {
  const said = renderRequest().url.searchParams
  const rules = queryKeyOf('access', 'getRoleRules', undefined)
  const permissions = queryKeyOf('access', 'listPermissions', permissionsRead)
  const roleId = said.get('role') ?? ''
  const tab = said.get('tab') ?? ''
  const holders = holdersRead(roleId, 1, tab === 'people' ? (said.get('q') ?? '') : '')
  const held = queryKeyOf('access', 'listRoleGrants', holders)
  const handed = await answersOf([
    {
      key: rules,
      exit: readApiExit(accessApi, (client) => client.access.getRoleRules(), { key: rules }),
    },
    {
      key: permissions,
      exit: readApiExit(accessApi, (client) => client.access.listPermissions(permissionsRead), {
        key: permissions,
      }),
    },
    // named in the column beside what it may do, and listed on a side of their own
    ...(ID.test(roleId) && (tab === '' || tab === 'people')
      ? [
          {
            key: held,
            exit: readApiExit(accessApi, (client) => client.access.listRoleGrants(holders), {
              key: held,
            }),
          },
        ]
      : []),
  ])
  return (
    <QueryHydration {...handed}>
      <RolesPage />
    </QueryHydration>
  )
}
