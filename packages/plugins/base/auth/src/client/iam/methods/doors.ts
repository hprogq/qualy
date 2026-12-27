import type { ApiResult } from '@qualy/web-runtime/api'
import type { authApi } from '../../api.ts'

// The ways into the workspace as their page holds them, and what is asked of
// them there.

export type Door = ApiResult<typeof authApi, 'identity', 'listAuthProviders'>['providers'][number]
export type DoorDetail = ApiResult<typeof authApi, 'identity', 'getAuthProvider'>
export type Activity = ApiResult<typeof authApi, 'identity', 'getAuthProviderActivity'>
export type DoorActivity = Activity['doors'][number]
export type UserTypeRow = ApiResult<
  typeof authApi,
  'identity',
  'listUserTypes'
>['userTypes'][number]

export const inService = (door: Door) => door.status === 'active'

/** the doors as the sign-in page has them, and the ones that are not on it */
export const groupsOf = (doors: readonly Door[]) => ({
  primary: doors.filter((door) => inService(door) && door.prominence === 'primary'),
  secondary: doors.filter((door) => inService(door) && door.prominence === 'secondary'),
  resting: doors.filter((door) => !inService(door)),
})

export interface Arrangement {
  readonly primary: readonly string[]
  readonly secondary: readonly string[]
}

/** an arrangement names every door; one out of service keeps to the group it was in */
export const wholeOf = (doors: readonly Door[], { primary, secondary }: Arrangement) => {
  const resting = (group: Door['prominence']) =>
    doors.filter((door) => !inService(door) && door.prominence === group).map(({ id }) => id)
  return {
    primary: [...primary, ...resting('primary')],
    secondary: [...secondary, ...resting('secondary')],
  }
}

/** how often a door was tried in the days that are told of */
export const triedOf = (activity: DoorActivity | undefined) =>
  (activity?.days ?? []).reduce((sum, day) => sum + day.succeeded + day.failed, 0)
