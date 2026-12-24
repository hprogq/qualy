import type { ApiResult } from '@qualy/web-runtime/api'
import { accessApi } from '../api.ts'

// A role as the api answers it, and as its page configures it.

/** the row as the api answers it, not a copy that can drift from it */
export type RoleRow = ApiResult<typeof accessApi, 'access', 'listRoles'>['roles'][number]

export type Tab = 'permissions' | 'eligibility' | 'appointment' | 'holders'

export type RoleOptions = ApiResult<typeof accessApi, 'access', 'getRoleOptions'>

/** one read behind a tab, as the query says it stands */
export interface TabRead<T> {
  readonly data: T | undefined
  readonly error: unknown
  readonly isPending: boolean
  readonly isError: boolean
  readonly isFetching: boolean
  readonly refetch: () => unknown
}
