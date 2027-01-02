import { Exit } from 'effect'
import { recentTenant } from '@qualy/auth-contract/recent-tenant'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { authApi } from './api.ts'
import TenantsPage from './TenantsPage.tsx'

// The deployment's own address as a server renders it: the tenants there
// are and the one chosen here before, so the page is right from its first frame.

export default async function ChooseTenant() {
  const listed = await readApiExit(authApi, (client) => client.auth.listTenants())
  return (
    <TenantsPage
      rendered={{
        tenants: Exit.isSuccess(listed) ? listed.value.tenants : undefined,
        recent: recentTenant(renderRequest().cookie),
      }}
    />
  )
}
