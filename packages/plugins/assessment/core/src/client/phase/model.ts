import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'

/** the round a page stands in, as every page of it reads it */
export type BatchDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatch'>['batch']
