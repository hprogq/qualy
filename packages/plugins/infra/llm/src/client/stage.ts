import type { SettingsView } from '../api.ts'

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

/** what a page of this one is about: one of the three, or an ability by its code */
export const AGREEMENT = 'agreement'
export const CHANGES = 'changes'
