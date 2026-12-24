import type { FormulaRevisionDetail } from '../../api.ts'
import * as m from '#messages'

/** how a saved state of the draft came to be; null for a plain save */
export const originWords = ({
  origin,
  candidate,
  sourceVersion,
  sourceDraftRevisionNo,
}: Pick<
  FormulaRevisionDetail,
  'origin' | 'candidate' | 'sourceVersion' | 'sourceDraftRevisionNo'
>): string | null => {
  switch (origin) {
    case 'created':
      return m.history_revisionCreated()
    case 'copied-from-template':
      return m.history_revisionCopied()
    case 'restored-from-version':
      return m.history_revisionRestoredRelease({ name: sourceVersion?.releaseName ?? '' })
    case 'restored-from-draft':
      return m.history_revisionRestoredRevision({ number: sourceDraftRevisionNo ?? 0 })
    case 'saved':
      return candidate === null
        ? null
        : (candidate.edited ? m.history_revisionAssistedEdited : m.history_revisionAssisted)()
  }
}
