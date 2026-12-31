import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../../api.ts'

// What the api answers about the questions of a round, by the names these
// pages call it.

export type StandingDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getQuestionsStanding'
>['items'][number]
export type GroupsDto = ApiResult<typeof assessmentApi, 'assessment', 'listScoreGroups'>
export type AlertsDto = ApiResult<typeof assessmentApi, 'assessment', 'reviewAlerts'>
export type VacanciesDto = ApiResult<typeof assessmentApi, 'assessment', 'listVacancies'>
export type VacantStep = VacanciesDto['steps'][number]
