import type { RelatedClause } from './use-bound.ts'
import * as m from '#messages'

/** what of a question a clause has to do with, as a model says it */
export const aboutWords = (about: RelatedClause['about']): string => {
  switch (about.kind) {
    case 'field':
      return m.about_field({ name: about.name })
    case 'worth':
      return m.about_worth()
    case 'whole':
      return m.about_whole()
  }
}
