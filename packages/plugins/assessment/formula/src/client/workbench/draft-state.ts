import type { FormulaDetail } from '../../api.ts'
import * as m from '#messages'

// How a formula stands as a whole, in a word: what is unsaved comes before
// what is unpublished, and either before what is only the way things are.

export interface DraftState {
  readonly key:
    | 'archived'
    | 'publishing'
    | 'saving'
    | 'unsaved'
    | 'unpublished'
    | 'ahead'
    | 'published'
  readonly tone: 'due' | 'past' | 'settled'
  readonly words: string
  /** the same in as few words as a phone has room for */
  readonly brief: string
}

export const draftStateOf = ({
  formula,
  dirty,
  saving,
  publishing,
  relation,
}: {
  readonly formula: Pick<FormulaDetail, 'status' | 'latestVersionNo'>
  readonly dirty: boolean
  readonly saving: boolean
  readonly publishing: boolean
  /** the saved draft against the latest publication; unknown until that was read */
  readonly relation: 'same' | 'ahead' | 'unknown'
}): DraftState => {
  const state = (
    key: DraftState['key'],
    tone: DraftState['tone'],
    words: string,
    brief = words,
  ): DraftState => ({ key, tone, words, brief })
  if (formula.status === 'archived') return state('archived', 'past', m.status_archived())
  if (publishing) return state('publishing', 'due', m.editor_draftPublishing())
  if (saving) return state('saving', 'due', m.editor_draftSaving())
  if (dirty) return state('unsaved', 'due', m.state_unsaved(), m.editor_draftDirty())
  if (formula.latestVersionNo === null) return state('unpublished', 'past', m.state_draft())
  return relation === 'ahead'
    ? state('ahead', 'due', m.state_ahead(), m.editor_draftUnpublished())
    : state('published', 'settled', m.editor_headerPublished())
}
