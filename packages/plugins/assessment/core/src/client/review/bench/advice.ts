import type { EvidenceFieldSpec } from '../../entry/evidence-spec.ts'
import { answerOf, fieldsOf } from '../../entry/model.ts'
import {
  materializeSuggestion,
  suggestionDraftInvalid,
  suggestionDraftsOf,
} from '../decide/suggestion.ts'
import type { ReviewDto } from '../dto.ts'

// Advice to whoever filed a claim, between the boxes it is typed into and the
// filing it goes out as.

/** what is advised for a field, by the field's key, as it was typed */
export type Advice = Readonly<Record<string, string>>

export const filedIn = (review: ReviewDto) =>
  (review.revision.payload ?? {}) as Record<string, unknown>

/** the fields advice may be about */
export const advisable = (review: ReviewDto): readonly EvidenceFieldSpec[] =>
  fieldsOf(review.form.formConfig).filter((field) => field.type !== 'attachment')

/** the advice a refusal went out with, for its window to open on again */
export const adviceOf = (review: ReviewDto, suggested: unknown): Advice =>
  suggestionDraftsOf(advisable(review), filedIn(review), suggested)

/** a value typed that could never be the field's */
export const adviceWrong = (fields: readonly EvidenceFieldSpec[], advice: Advice): boolean =>
  fields.some((field) => suggestionDraftInvalid(field, answerOf(advice, field.key) ?? ''))

/** the advice as it goes out: the whole filing with those fields changed, or nothing */
export const adviceSent = (
  review: ReviewDto,
  fields: readonly EvidenceFieldSpec[],
  advice: Advice,
): { readonly suggestedPayload?: unknown } => {
  const changes = fields.flatMap((field) => {
    const said = answerOf(advice, field.key) ?? ''
    return said.trim() === '' ? [] : [[field.key, materializeSuggestion(field, said)] as const]
  })
  return changes.length === 0
    ? {}
    : { suggestedPayload: { ...filedIn(review), ...Object.fromEntries(changes) } }
}
