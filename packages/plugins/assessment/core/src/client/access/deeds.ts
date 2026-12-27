import { lazy } from 'react'
import type { ClientOf } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import type { ChangeDto, StaffPersonDto } from './dto.ts'

// What may be done about the staff of a round from here. Each act is asked
// about before it is done; what opens over the page comes when it is needed.

type Client = ClientOf<typeof assessmentApi>['assessment']
/** what one endpoint is sent */
type Sent<Name extends keyof Client> = Parameters<Client[Name]>[0] extends {
  readonly payload: infer Payload
}
  ? Payload
  : never

export type ChosenStaff = Sent<'turnAccess'>['whom']
export type ChosenAppointments = Sent<'revokeAppointments'>['appointments']
export type ChosenChanges = Sent<'decideAccessChanges'>['changes']
export type Appointing = Sent<'planAppointments'>

/** the people an act is about: how the server is told, how many, and the names of the first */
export interface People {
  readonly whom: ChosenStaff
  readonly many: number
  readonly names: readonly string[]
}

/** what an appointment begins with where it is asked for from something on the page */
export interface Begun {
  readonly people?: readonly Pick<StaffPersonDto, 'userId' | 'name' | 'businessNo'>[]
  readonly roleId?: string
  readonly unitIds?: readonly string[]
  /** the step of review somebody is brought in for */
  readonly duty?: string
  /** whose review work is handed over */
  readonly from?: { readonly userId: string; readonly name: string; readonly where: string }
  readonly note?: string
}

export type StaffDeed =
  | { readonly kind: 'grant'; readonly begun: Begun }
  | { readonly kind: 'import' }
  | { readonly kind: 'export'; readonly whom: People | null }
  | {
      readonly kind: 'accept' | 'refuse'
      readonly changes: ChosenChanges
      readonly many: number
      /** the one it is about, where it is about one */
      readonly only: ChangeDto | null
    }
  /** turned off for them; one capability of one person is not asked which */
  | { readonly kind: 'off'; readonly people: People; readonly code: string | null }
  | { readonly kind: 'revoke' | 'until'; readonly appointments: ChosenAppointments }

const load = {
  open: () => import('./OpenStaff.tsx'),
  grant: () => import('./GrantDialog.tsx'),
  bring: () => import('./ImportDialog.tsx'),
  take: () => import('./StaffExport.tsx'),
  acts: () => import('./ActDialogs.tsx'),
}

export const OpenStaff = lazy(() => load.open().then((one) => ({ default: one.OpenStaff })))
export const GrantDialog = lazy(() => load.grant().then((one) => ({ default: one.GrantDialog })))
export const ImportDialog = lazy(() => load.bring().then((one) => ({ default: one.ImportDialog })))
export const StaffExport = lazy(() => load.take().then((one) => ({ default: one.StaffExport })))
export const DecideDialog = lazy(() => load.acts().then((one) => ({ default: one.DecideDialog })))
export const TurnOffDialog = lazy(() => load.acts().then((one) => ({ default: one.TurnOffDialog })))
export const RevokeDialog = lazy(() => load.acts().then((one) => ({ default: one.RevokeDialog })))
export const UntilDialog = lazy(() => load.acts().then((one) => ({ default: one.UntilDialog })))

/** brings what opens over the page before anybody asks for it; settled with the drawer */
export const fetchStaffLayers = () => {
  for (const one of [load.acts, load.grant]) one().catch(() => {})
  return load.open()
}
