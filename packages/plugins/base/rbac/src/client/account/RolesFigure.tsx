'use client'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { accessApi } from '../api.ts'
import { GRANT_FRESH_MS } from '../grant-presenter.ts'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { ACCOUNT_ROLES } from '../../account.ts'

/** how many roles the reader holds, beside the page that tells of them */
export default function RolesFigure({ context }: { context: NavigationBadgeContext }) {
  return context.navigationId === ACCOUNT_ROLES ? <Many /> : null
}

function Many() {
  const query = useApiQuery(accessApi)
  const read = useQuery({
    ...query.access.listSelfRoles.queryOptions({}),
    staleTime: GRANT_FRESH_MS,
  })
  const many = read.data?.roles.length ?? 0
  return many === 0 ? null : many
}
