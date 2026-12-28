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
  { withdrawn, current, draft, keeps }: Charter,
  edition: Edition,
): { readonly words: string; readonly tone?: 'ok' | 'due' } => {
  if (edition.state === 'proofreading') {
    return { words: current === null ? m.state_proofreading() : m.state_revising(), tone: 'due' }
  }
  const unread = UNREAD[edition.state]
  if (unread !== undefined) return { words: unread(), tone: 'due' }
  if (withdrawn) return { words: m.charter_withdrawn() }
  if (edition.state === 'replaced') return { words: m.state_replaced({ number: edition.number }) }
  return keeps && draft !== null
    ? { words: m.state_currentRevising(), tone: 'due' }
    : { words: m.charter_current(), tone: 'ok' }
}
