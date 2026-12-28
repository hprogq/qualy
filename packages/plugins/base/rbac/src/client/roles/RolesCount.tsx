'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { accessApi } from '../api.ts'
import * as m from '#messages'

/** how many roles there are, beside the page that holds them */
export default function RolesCount({ context }: { context: NavigationBadgeContext }) {
  return context.navigationId === 'rbac/roles/nav' ? <Many /> : null
}

function Many() {
  const { data } = useQuery(useApiQuery(accessApi).access.getRoleRules.queryOptions())
  return data === undefined ? null : m.role_figure({ count: data.roles.length })
}
