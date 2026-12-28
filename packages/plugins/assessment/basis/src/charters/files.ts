import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { defineReadContext } from '@qualy/plugin-storage/content'

// The file a charter came as, for whoever may open the whole of it.

const context = Schema.Struct({ charterId: uuidInput, editionId: uuidInput })
declare module '@qualy/plugin-storage/content' {
  interface ReadContextTypes {
    readonly 'assessment-basis/original': typeof context.Type
  }
}
export const OriginalFiles = defineReadContext('assessment-basis/original', context)
