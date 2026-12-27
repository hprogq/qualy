import type { ApiResult } from '@qualy/web-runtime/api'
import type { accessApi } from '../api.ts'

// The roles the reader holds, for the pages of their own account.

type Told = ApiResult<typeof accessApi, 'access', 'listSelfRoles'>
export type OwnRole = Told['roles'][number]
export type OwnUnit = Told['units'][number]

/** what they may do, under what it is about; one permission once, whichever roles carry it */
export const permissionsOf = (
  roles: readonly OwnRole[],
): readonly { readonly group: string; readonly names: readonly string[] }[] => {
  const groups = new Map<string, Set<string>>()
  for (const { group, name } of roles.flatMap(({ permissions }) => permissions)) {
    const names = groups.get(group ?? '') ?? new Set()
    groups.set(group ?? '', names.add(name))
  }
  return [...groups].map(([group, names]) => ({ group, names: [...names] }))
}
