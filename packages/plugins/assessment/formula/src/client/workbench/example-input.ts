import type { NormalizedInputSchema } from '@qualy/value-schema'
import { fieldsOfInput, materializeField, type FieldDraft } from '@qualy/web-value-form/model'

/**
 * What an example keeps of what is filled in: the values, and what was typed
 * where that is no value yet, so that nothing is lost and all of it can be
 * corrected. A field nobody answered is not there.
 */
export const inputFrom = (
  parameters: NormalizedInputSchema,
  drafts: Readonly<Record<string, FieldDraft>>,
): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    fieldsOfInput(parameters).flatMap(({ id, schema }) => {
      const read = materializeField(schema, drafts[id])
      return read.kind === 'empty'
        ? []
        : [[id, read.kind === 'value' ? read.value : drafts[id]] as const]
    }),
  )
