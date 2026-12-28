import type { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import type * as E from '../../errors.ts'
import * as m from '#messages'

/** every way the library refuses something; a new one does not compile until it is worded */
export type LibraryRefusal =
  | E.CharterChanged
  | E.CharterNotFound
  | E.CharterRefused
  | E.CharterSharingChanged
  | E.CharterUploadRefused
  | E.NoModel
  | E.ReviewPointsChanged
  | BatchNotFound
  | ItemNotFound

const refusedWords = (reason: E.CharterRefused['reason']): string => {
  switch (reason) {
    case 'not-proofreading':
      return m.refused_notProofreading()
    case 'doubts-left':
      return m.refused_doubtsLeft()
    case 'pages-left':
      return m.refused_pagesLeft()
    case 'empty':
      return m.refused_empty()
    case 'draft-there':
      return m.refused_draftThere()
    case 'not-published':
      return m.refused_notPublished()
    case 'nothing-before':
      return m.refused_nothingBefore()
    case 'no-model':
      return m.refused_noModel()
  }
}

/** what the store has against a file, in the few words that help whoever chose it */
export const uploadWords = (reason: string): string => {
  switch (reason) {
    case 'too-large':
    case 'oversized':
      return m.upload_tooLarge()
    case 'empty':
      return m.upload_empty()
    default:
      return m.upload_failed()
  }
}

const NO_MODEL: Readonly<Record<E.NoModel['reason'], () => string>> = {
  none: m.refused_noModel,
  busy: m.refused_modelBusy,
  failed: m.refused_modelFailed,
}

export const refusalWords = (refusal: LibraryRefusal): string => {
  switch (refusal._tag) {
    case 'ASSESSMENT_CHARTER_CHANGED':
      return m.refused_changed()
    case 'ASSESSMENT_CHARTER_NOT_FOUND':
      return m.refused_notFound()
    case 'ASSESSMENT_CHARTER_REFUSED':
      return refusedWords(refusal.reason)
    case 'ASSESSMENT_CHARTER_SHARING_CHANGED':
      return m.refused_sharingChanged()
    case 'ASSESSMENT_CHARTER_UPLOAD_REFUSED':
      return uploadWords(refusal.reason)
    case 'ASSESSMENT_BASIS_NO_MODEL':
      return NO_MODEL[refusal.reason]()
    case 'ASSESSMENT_REVIEW_POINTS_CHANGED':
      return m.refused_listChanged()
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.refused_noRound()
    case 'ASSESSMENT_ITEM_NOT_FOUND':
      return m.refused_noQuestion()
  }
}
