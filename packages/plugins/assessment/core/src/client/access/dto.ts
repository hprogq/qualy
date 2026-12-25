import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'

// The answers the page of a round's staff is drawn from, by name.

type Answer<
  Name extends
    | 'getAccess'
    | 'listAccessPeople'
    | 'getAccessPerson'
    | 'listAccessChanges'
    | 'listTemporaryAccess'
    | 'listDuties'
    | 'getDuty'
    | 'listAccessActs'
    | 'appointmentOptions',
> = ApiResult<typeof assessmentApi, 'assessment', Name>

export type StaffDto = Answer<'listAccessPeople'>
export type StaffRow = StaffDto['items'][number]
export type StaffPersonDto = StaffRow['person']
export type PersonDto = Answer<'getAccessPerson'>
export type HoldingDto = PersonDto['holdings'][number]
export type ChangeDto = Answer<'listAccessChanges'>['items'][number]
export type TemporaryDto = Answer<'listTemporaryAccess'>['items'][number]
export type DutyDto = Answer<'listDuties'>['items'][number]
export type DutyRefDto = TemporaryDto['empties'][number]
export type OpenDutyDto = Answer<'getDuty'>
export type ActDto = Answer<'listAccessActs'>['items'][number]
export type OptionsDto = Answer<'appointmentOptions'>
export type RoleDto = OptionsDto['roles'][number]
