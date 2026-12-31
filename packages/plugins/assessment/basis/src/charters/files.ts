import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { defineReadContext } from '@qualy/plugin-storage/content'

// The file a charter came as, for whoever may open the whole of it, and what
// its pages look like, for whoever may read what stands on them.

const edition = Schema.Struct({ charterId: uuidInput, editionId: uuidInput })
const charter = Schema.Struct({ charterId: uuidInput })
const clause = Schema.Struct({ itemId: uuidInput, clauseId: uuidInput })
const ofRound = Schema.Struct({ batchId: uuidInput, clauseId: uuidInput })
declare module '@qualy/plugin-storage/content' {
  interface ReadContextTypes {
    readonly 'assessment-basis/original': typeof edition.Type
    readonly 'assessment-basis/pages': typeof charter.Type
    readonly 'assessment-basis/clause-pages': typeof clause.Type
    readonly 'assessment-basis/round-clause-pages': typeof ofRound.Type
  }
}
export const OriginalFiles = defineReadContext('assessment-basis/original', edition)
/** the pages of a charter beside its text: the same whichever of its editions is open, which are often of one file */
export const PagePictures = defineReadContext('assessment-basis/pages', charter)
/** and those of the file a clause stands in that a question goes by */
export const ClausePictures = defineReadContext('assessment-basis/clause-pages', clause)
/** the same for whoever runs a round, before any question goes by it */
export const RoundClausePictures = defineReadContext('assessment-basis/round-clause-pages', ofRound)
