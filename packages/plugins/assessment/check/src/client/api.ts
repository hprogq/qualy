import { Api } from '@qualy/api-kit/local'
import type { ApiResult } from '@qualy/web-runtime/api'
import { checkApiGroup } from '../api.ts'

// this plugin's typed client surface: its own group only
export const checkApi = Api.local(checkApiGroup)

export type Policy = ApiResult<typeof checkApi, 'assessmentCheck', 'getCheckPolicy'>
export type Term = Policy['terms'][number]
export type Round = ApiResult<
  typeof checkApi,
  'assessmentCheck',
  'listCheckRounds'
>['items'][number]

export const roundRead = (batchId: string) => ({ params: { batchId } })
