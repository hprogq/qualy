import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'

/** a step as it would stand for one participant, with whoever can take it */
export type StageDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'previewReviewRoutes'
>['stages'][number]
