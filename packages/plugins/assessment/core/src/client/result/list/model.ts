import type { ApiResult } from '@qualy/web-runtime/api'
import { assessmentApi } from '../../api.ts'
import { unitPathOf } from '../../roster/unit-path.ts'

// Somebody on the roster, as their row says them.

export type RosterRowDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listParticipantAccounts'
>['items'][number]

export type UnitSaid = ReturnType<typeof unitPathOf>
