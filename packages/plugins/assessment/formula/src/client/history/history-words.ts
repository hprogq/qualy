import type { FormulaHistoryEntry, FormulaVersionView } from '../../api.ts'
import { changeWords } from '../words/change-words.ts'
import * as m from '#messages'

/** what a save is, where it is not simply what was typed */
const originWords = (revision: FormulaHistoryEntry): string | null => {
  switch (revision.origin) {
    case 'created':
      return m.history_revisionCreated()
    case 'copied-from-template':
      return m.history_revisionCopied()
    case 'restored-from-version':
      return m.history_revisionRestoredRelease({ name: revision.sourceVersion?.releaseName ?? '' })
    case 'restored-from-draft':
      return m.history_restoredEarlier()
    case 'saved':
      return null
  }
}

/** a save in a few words: what it changed, or where it came from */
export const revisionWords = (revision: FormulaHistoryEntry): string => {
  const origin = originWords(revision)
  if (origin !== null) return origin
  const changed = revision.changes === null ? null : changeWords(revision.changes)
  return changed === null ? m.history_revisionSaved() : m.history_saved({ changes: changed })
}

/** where a publication is at work, and who was offered it */
export const releaseWords = ({ usedCount = 0, sharedCount = 0 }: FormulaVersionView): string =>
  [
    usedCount === 0 ? m.release_unused() : m.release_usedBy({ count: usedCount }),
    sharedCount === 0 ? m.sharing_private() : m.release_sharedWith({ count: sharedCount }),
  ].join(m.words_and())
