import type { ApiResult } from '@qualy/web-runtime/api'
import { assessmentApi } from '../api.ts'

// The rounds as the list reads them.

export type Running = ApiResult<typeof assessmentApi, 'assessment', 'listMyStanding'>

export type Rounds = ApiResult<typeof assessmentApi, 'assessment', 'listBatches'>
export type RoundRow = Rounds['items'][number]
