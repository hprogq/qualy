import { lazy } from 'react'
import type { Deed as ClaimDeed } from '../round-claims/deeds.ts'
import type { Whom } from './use-people-picks.ts'
import type { MovedRow } from './use-roster.ts'

// What may be done to the people of a round from here: added, taken off, let
// back in, taken to where the organization has them or left where the round
// does, or taken away as a file. Each is asked about before it is done.

/** somebody an act is about, by what tells them from somebody else */
export interface NamedOne {
  readonly id: string
  readonly name: string
  readonly number: string | null
  readonly unit: string
}

/** the people an act is about: how many, how the server is told, and those of them that are known by name */
export interface DeedOn {
  readonly many: number
  readonly whom: Whom
  readonly named: readonly NamedOne[]
}

export type RosterDeed =
  | { readonly kind: 'add'; readonly numbers: readonly string[] }
  | { readonly kind: 'remove'; readonly chosen: DeedOn }
  | { readonly kind: 'readmit'; readonly chosen: DeedOn }
  | { readonly kind: 'sync' | 'keep'; readonly rows: readonly MovedRow[] }
  /** only the people taken, or as many of the list as is chosen in the dialog */
  | { readonly kind: 'take'; readonly chosen: DeedOn | null }
  /** what is done to one of somebody's claims */
  | ClaimDeed

const load = {
  open: () => import('./OpenPerson.tsx'),
  add: () => import('./AddPeople.tsx'),
  change: () => import('./ChangeDialogs.tsx'),
  take: () => import('./RosterExport.tsx'),
}
export const OpenPerson = lazy(() => load.open().then((one) => ({ default: one.OpenPerson })))
export const AddPeople = lazy(() => load.add().then((one) => ({ default: one.AddPeople })))
export const RemoveDialog = lazy(() => load.change().then((one) => ({ default: one.RemoveDialog })))
export const ReadmitDialog = lazy(() =>
  load.change().then((one) => ({ default: one.ReadmitDialog })),
)
export const PlacementDialog = lazy(() =>
  load.change().then((one) => ({ default: one.PlacementDialog })),
)
export const RosterExport = lazy(() => load.take().then((one) => ({ default: one.RosterExport })))

/** brings what opens over the page before anybody asks for it; settled with the drawer */
export const fetchRosterLayers = (may: boolean) => {
  load.take().catch(() => {})
  if (may) {
    load.add().catch(() => {})
    load.change().catch(() => {})
  }
  return load.open()
}
