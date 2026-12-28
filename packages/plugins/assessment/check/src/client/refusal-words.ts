import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import type { CheckTermsChanged, CheckTooLate, CheckUnavailable } from '../errors.ts'
import * as m from '#messages'

export type CheckRefusal = BatchNotFound | CheckTermsChanged | CheckTooLate | CheckUnavailable

export const refusalWords = (refusal: CheckRefusal): string => {
  switch (refusal._tag) {
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.refused_noRound()
    case 'ASSESSMENT_CHECK_TERMS_CHANGED':
      return m.refused_termsChanged()
    case 'ASSESSMENT_CHECK_TOO_LATE':
      return m.refused_tooLate()
    case 'ASSESSMENT_CHECK_UNAVAILABLE':
      return m.refused_unavailable()
  }
}
