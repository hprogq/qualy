import type { Charter, Edition } from '../api.ts'
import * as m from '#messages'

// How a charter and an edition of it stand, for every part of its page to say
// the same.

/** an edition nobody can read yet: its file waits, is being read, or could not be */
const UNREAD: Partial<Readonly<Record<Edition['state'], () => string>>> = {
  waiting: m.waits,
  reading: m.state_reading,
  locked: m.way_locked,
  unreadable: m.way_unreadable,
}
export const isUnread = ({ state }: Pick<Edition, 'state'>): boolean => UNREAD[state] !== undefined

/** a program or a model is at it, and it says something else in a moment */
export const isAtWork = ({ state, tidying }: Pick<Edition, 'state' | 'tidying'>): boolean =>
  state === 'waiting' || state === 'reading' || tidying === 'working'

/** another file may come in as its next edition: its keepers have none of it in hand */
export const isRenewable = ({ keeps, current, draft, withdrawn }: Charter): boolean =>
  keeps && current !== null && draft === null && !withdrawn

/** in a few words, and by its colour */
export const standing = (
  { withdrawn, upcoming, current, draft }: Charter,
  edition: Edition,
  {
    unsaved,
    open,
  }: {
    /** something on the page is with nobody else yet */
    readonly unsaved: boolean
    /** how much of it could not be read for sure, and nobody has settled */
    readonly open: number
  },
): { readonly words: string; readonly tone?: 'ok' | 'due' } => {
  const unread = UNREAD[edition.state]
  if (unread !== undefined) return { words: unread(), tone: 'due' }
  if (edition.state === 'proofreading') {
    if (open > 0) return { words: m.left_doubts({ count: open }), tone: 'due' }
    return {
      words: current === null ? m.state_unpublished() : m.dictionary_changedSince(),
      tone: 'due',
    }
  }
  if (withdrawn) return { words: m.charter_withdrawn() }
  if (edition.state === 'replaced') return { words: m.state_older() }
  if (unsaved || draft !== null) return { words: m.dictionary_changedSince(), tone: 'due' }
  return upcoming ? { words: m.charter_upcoming() } : { words: m.charter_current(), tone: 'ok' }
}
