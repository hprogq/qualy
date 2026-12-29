import type { ListedCharter } from '../api.ts'
import type { StateTone } from '../kit/StateWord.tsx'
import * as m from '#messages'

/** how a charter in a list stands, in the words its own page has for it */
export const standingOf = ({
  withdrawn,
  revising,
  upcoming,
}: Pick<ListedCharter, 'withdrawn' | 'revising' | 'upcoming'>): {
  readonly words: string
  readonly tone: StateTone
} => {
  if (withdrawn) return { words: m.charter_withdrawn(), tone: 'past' }
  if (revising) return { words: m.dictionary_changedSince(), tone: 'due' }
  if (upcoming) return { words: m.charter_upcoming(), tone: 'past' }
  return { words: m.charter_current(), tone: 'ok' }
}
