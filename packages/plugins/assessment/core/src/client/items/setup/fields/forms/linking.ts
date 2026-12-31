import { type ChoiceSchema, kindOf } from '@qualy/value-schema'
import { admittedSchemaOf } from '../../../editor/draft/schema.ts'
import { type FieldDraft, linkOf } from '../../../editor/draft/shape.ts'
import type { Question } from '../../../editor/use-question.ts'

/** the fields of the form that could be the filing side of a determination, and are nobody's yet */
export const freeFieldsFor = (question: Question, handle: string): readonly FieldDraft[] => {
  const { draft, contract } = question
  const recognition = question.recognitionOf(handle)
  const seat = question.parameterOf(handle)
  if (recognition === undefined || seat === undefined) return []
  const kind = kindOf(admittedSchemaOf(recognition, seat.schema))
  return draft.fields.filter(
    (field) => field.type === kind && linkOf(draft, contract, field.id) === undefined,
  )
}

/** the two become one: at once where they say the same, and else once it is said which option is which */
export const linkWith = (question: Question, handle: string, field: FieldDraft) => {
  const recognition = question.recognitionOf(handle)
  const seat = question.parameterOf(handle)
  if (recognition === undefined || seat === undefined) return
  if (field.type !== 'choice') {
    question.linkField(handle, field.id)
    return
  }
  const admitted = admittedSchemaOf(recognition, seat.schema) as ChoiceSchema
  const labels = admitted['x-qualy-enumLabels'] ?? {}
  const live = field.options.filter(({ enabled }) => enabled)
  const alike = live.map(
    ({ id, label }) =>
      [
        id,
        admitted.enum.find((value) => (labels[value] ?? value).trim() === label.trim()),
      ] as const,
  )
  if (alike.every((pair): pair is readonly [string, string] => pair[1] !== undefined)) {
    question.applyMapping(handle, field.id, Object.fromEntries(alike))
  } else question.setMatching({ handle, fieldId: field.id })
}
