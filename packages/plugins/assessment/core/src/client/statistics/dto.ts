import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'

type Api = typeof assessmentApi

export type FrameDto = ApiResult<Api, 'assessment', 'getStatistics'>
export type SpreadDto = ApiResult<Api, 'assessment', 'getScoreSpread'>
export type GroupsDto = ApiResult<Api, 'assessment', 'getGroupStatistics'>
export type GroupDto = GroupsDto['groups'][number]
export type UnitsDto = ApiResult<Api, 'assessment', 'listUnitStatistics'>
export type UnitDto = UnitsDto['items'][number]
export type StripDto = GroupDto['strip']
export type ItemsDto = ApiResult<Api, 'assessment', 'getItemStatistics'>
export type ItemDto = ItemsDto['items'][number]
export type ReviewsDto = ApiResult<Api, 'assessment', 'getReviewStatistics'>
export type FlowDto = NonNullable<ReviewsDto['flow']>
export type StepDto = ReviewsDto['steps'][number]
export type ReviewersDto = ApiResult<Api, 'assessment', 'getReviewerStatistics'>
export type ReviewerDto = ReviewersDto['reviewers'][number]
