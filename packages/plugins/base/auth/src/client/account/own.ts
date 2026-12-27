import type { ApiResult } from '@qualy/web-runtime/api'
import type { authApi } from '../api.ts'

// The reader's own account as the server tells it, for the pages that keep it.

export type Own = ApiResult<typeof authApi, 'self', 'getSelf'>
export type OwnWay = ApiResult<typeof authApi, 'self', 'listSelfEntrances'>['entrances'][number]

/** whether this way would let them in as they stand; every one listed is in service and admits them */
export const opensFor = (way: OwnWay, own: Pick<Own, 'email' | 'businessNo'>): boolean =>
  way.resolution?.mode === 'user-field'
    ? own[way.resolution.field] !== null &&
      (way.binding?.mode !== 'managed' || way.bound?.hasCredential === true)
    : way.bound !== null

/** a password is set with the one there is, or on an address that is proven to be theirs */
export const mayTakePassword = (own: Pick<Own, 'passwordStatus' | 'emailVerified'>): boolean =>
  own.passwordStatus === 'set' || (own.passwordStatus === 'unset' && own.emailVerified)
