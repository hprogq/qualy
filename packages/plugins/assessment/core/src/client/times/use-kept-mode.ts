import { useLayoutPreference } from '@qualy/ui/layout-preferences'
import type { TimesMode } from './open.ts'

/** the way a timetable was last told, which it is told in again */
export const useKeptMode = (): TimesMode =>
  useLayoutPreference('timetable-by-act') ? 'act' : 'stage'
