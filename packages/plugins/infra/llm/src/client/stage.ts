import type { CapabilityState, SettingsView } from '../api.ts'

/**
 * Where an institution stands with AI: never turned on, turned off again, in
 * use, or held until somebody confirms what has moved.
 */
export type Stage = 'before' | 'off' | 'paused' | 'on'

export const stageOf = ({ service, details }: Pick<SettingsView, 'service' | 'details'>): Stage =>
  service.enabled
    ? service.state === 'paused'
      ? 'paused'
      : 'on'
    : details === null
      ? 'before'
      : 'off'

/**
 * How much of an open ability waits for somebody to confirm what has come to
 * it: all of it, only what is new, or nothing.
 */
export const waitsFor = ({
  enabled,
  available,
  state,
  added,
}: CapabilityState): 'all' | 'some' | null =>
  !enabled || !available || added.length === 0 ? null : state === 'paused' ? 'all' : 'some'

/** what a page of this one is about: one of these, or an ability by its code */
export const AGREEMENT = 'agreement'
export const CHANGES = 'changes'
export const PEOPLE = 'people'
