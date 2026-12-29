import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import * as m from '#messages'

export const refusalWords = (refusal: BatchNotFound): string => {
  switch (refusal._tag) {
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.refused_noRound()
  }
}
