import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'

/** one round as whoever judges it reads it */
export type ReviewDto = ApiResult<typeof assessmentApi, 'assessment', 'getReviewInstance'>['review']

/** another claim of the same person, and one of them whole */
export type OthersDto = ApiResult<typeof assessmentApi, 'assessment', 'listOtherClaims'>
export type OtherClaimDto = OthersDto['items'][number]
export type OtherFilingDto = ApiResult<typeof assessmentApi, 'assessment', 'getOtherClaim'>['claim']

/** something the question of a claim is judged by, besides the rule on it */
export type BasisDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getReviewBasis'
>['texts'][number]

/** what somebody who looked at the material before has to say of a claim */
export type HintsDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getReviewAdvice'
>['advice'][number]
