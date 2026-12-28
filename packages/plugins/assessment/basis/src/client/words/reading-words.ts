import type { ImportedCharter } from '../api.ts'
import * as m from '#messages'

// Why a file could not be read, and what to do about it, by the code the
// server gives.

export const unreadableWords = (reason: string | null): string => {
  if (reason === null) return m.unreadable_broken()
  if (reason === 'too-long') return m.unreadable_tooLong()
  if (reason === 'gone') return m.unreadable_gone()
  if (reason === 'kind:old-office') return m.unreadable_oldOffice()
  if (reason.startsWith('kind:')) return m.unreadable_kind()
  if (reason.startsWith('gave-up')) return m.unreadable_gaveUp()
  return m.unreadable_broken()
}

export const lockedWords = (reason: string | null): string => {
  switch (reason) {
    case 'wrong-password':
      return m.locked_wrong()
    case 'office':
      return m.locked_office()
    default:
      return m.locked_says()
  }
}

/** what an import waits for, in a word beside its name; nothing where it goes on by itself */
export const wayWords = ({ state, likely, unclear }: ImportedCharter): string | null => {
  switch (state) {
    case 'locked':
      return m.way_locked()
    case 'unreadable':
      return m.way_unreadable()
    case 'proofreading':
      if (likely !== null) return likely.how === 'same' ? m.way_same() : m.way_later()
      return unclear.length > 0 ? m.way_unclear() : null
    default:
      return null
  }
}
