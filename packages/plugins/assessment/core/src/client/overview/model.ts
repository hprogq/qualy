import type { ApiResult } from '@qualy/web-runtime/api'
import { assessmentApi } from '../api.ts'

// What the overview reads of a round for whoever opened it.

export type OverviewDto = ApiResult<typeof assessmentApi, 'assessment', 'getMyOverview'>
export type ActivityItem = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listMyActivity'
>['items'][number]
