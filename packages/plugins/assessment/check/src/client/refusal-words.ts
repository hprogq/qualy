import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import type { CheckTooLate } from '../errors.ts'
import * as m from '#messages'

export type CheckRefusal = BatchNotFound | CheckTooLate

export const refusalWords = (refusal: CheckRefusal): string => {
  switch (refusal._tag) {
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.refused_noRound()
    case 'ASSESSMENT_CHECK_TOO_LATE':
      return m.refused_tooLate()
  }
}
