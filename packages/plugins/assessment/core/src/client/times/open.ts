import { useSyncExternalStore } from 'react'

// The whole timetable, open or not.
//
// Every page of a round may ask for it - the head of the rail, the front page,
// a page that says until when its work may be done - and it is drawn once, by
// the head of the round, which stands on all of them.

export type TimesMode = 'stage' | 'act'

let asked: TimesMode | 'last' | null = null
const heard = new Set<() => void>()

const set = (next: typeof asked) => {
  asked = next
  for (const tell of heard) tell()
}

/** in the way it is asked for, or the one its reader last chose */
export const openTimes = (mode?: TimesMode) => set(mode ?? 'last')
export const closeTimes = () => set(null)

export const useTimesAsked = () =>
  useSyncExternalStore(
    (tell) => {
      heard.add(tell)
      return () => heard.delete(tell)
    },
    () => asked,
    () => null,
  )
