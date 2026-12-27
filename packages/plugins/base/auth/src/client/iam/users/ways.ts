import type { ApiResult } from '@qualy/web-runtime/api'
import type { authApi } from '../../api.ts'
import type { PersonDetail } from './frame.ts'

export type Entrance = ApiResult<
  typeof authApi,
  'identity',
  'listUserEntrances'
>['entrances'][number]

/** whether this way would let them in as they stand */
export const letsIn = (entrance: Entrance, user: PersonDetail['user']): boolean =>
  entrance.status === 'active' &&
  entrance.admits &&
  (entrance.resolution?.mode === 'user-field'
    ? user[entrance.resolution.field] !== null
    : entrance.bound !== null)
