import { Schema } from 'effect'
import { boundedText, uuidInput } from '@qualy/api-kit/schema'
import { itemConfigPayload, itemTypeCode } from './items.ts'

/**
 * A question as it stands where it is being written, saved or not, for
 * whoever is asked something about it. What it does not say yet is left out.
 */
export const candidateItem = Schema.Struct({
  /** the question being changed, when there is one */
  itemId: Schema.optional(uuidInput),
  itemType: itemTypeCode,
  title: boundedText(255),
  /** missing while nobody has said where it counts */
  scoreGroupId: Schema.optional(uuidInput),
  config: itemConfigPayload,
})
