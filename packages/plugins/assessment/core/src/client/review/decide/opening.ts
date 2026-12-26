import type { AtomicSchema } from '@qualy/value-schema'
import { draftsFromFields, materializeFields } from '@qualy/web-value-form/model'
import type { ReviewDto } from '../dto.ts'

// The values a claim opens on, and the key the page keeps what they come to
// under: a server works the amount out with the claim, so that it stands
// there from the first frame.

/** the values a reviewer finds set; null while one of them is still theirs to fill in */
export const openingValues = (
  review: Pick<ReviewDto, 'recognitionForm'>,
): Record<string, unknown> | null => {
  const form = review.recognitionForm
  if (form === null) return {}
  if (form.locked != null) return form.locked.values as Record<string, unknown>
  const fields = form.fields.map((field) => ({
    id: field.id,
    schema: field.schema as AtomicSchema,
  }))
  const drafts = draftsFromFields(fields, (form.seed ?? {}) as Record<string, unknown>)
  return materializeFields(fields, drafts).value
}

/** one determination, as a key: the same values in the same order are the same question */
export const askedKey = (values: Record<string, unknown>): string => JSON.stringify(values)

export const previewKey = (instanceId: string, asked: string | null) => [
  'assessment',
  'previewDetermination',
  instanceId,
  asked,
]
