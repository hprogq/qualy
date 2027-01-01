import { Exit } from 'effect'
import { recentInstitution } from '@qualy/auth-contract/recent-institution'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { authApi } from './api.ts'
import InstitutionsPage from './InstitutionsPage.tsx'

// The deployment's own address as a server renders it: the institutions there
// are and the one chosen here before, so the page is right from its first frame.

export default async function ChooseInstitution() {
  const listed = await readApiExit(authApi, (client) => client.auth.listInstitutions())
  return (
    <InstitutionsPage
      rendered={{
        institutions: Exit.isSuccess(listed) ? listed.value.institutions : undefined,
        recent: recentInstitution(renderRequest().cookie),
      }}
    />
  )
}
