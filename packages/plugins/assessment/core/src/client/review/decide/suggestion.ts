import { parseDecimal } from '@qualy/value-schema'
import type { EvidenceFieldSpec } from '../../entry/EvidenceForm.tsx'
import { answerOf } from '../../entry/model.ts'

// What a reviewer suggests a claim should say, field by field.

/** whether a typed suggestion draft could ever file as this field's value */
export const suggestionDraftInvalid = (field: EvidenceFieldSpec, draft: string): boolean => {
  const trimmed = draft.trim()
  if (trimmed === '') return false
  if (field.type === 'integer')
    return !/^-?\d+$/.test(trimmed) || !Number.isSafeInteger(Number(trimmed))
  if (field.type === 'decimal') return parseDecimal(trimmed) === null
  return false
}

/** the value a suggestion actually files: numbers as numbers, a yes or no as itself */
export const materializeSuggestion = (field: EvidenceFieldSpec, draft: string): unknown => {
  const trimmed = draft.trim()
  if (field.type === 'boolean') return trimmed === 'true'
  return field.type === 'integer' ? Number(trimmed) : trimmed
}

/**
 * The boxes a sent suggestion was typed into, read back out of it: every
 * field it changed, spelled the way that field's box takes it. What it kept
 * of theirs stays empty, which is what keeping theirs looks like.
 */
export const suggestionDraftsOf = (
  fields: readonly EvidenceFieldSpec[],
  filed: Record<string, unknown>,
  suggestedPayload: unknown,
): Record<string, string> => {
  if (suggestedPayload === null || typeof suggestedPayload !== 'object') return {}
  const sent = suggestedPayload as Record<string, unknown>
  const drafts: Record<string, string> = {}
  for (const field of fields) {
    const value = answerOf(sent, field.key)
    if (JSON.stringify(value) === JSON.stringify(answerOf(filed, field.key))) continue
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      drafts[field.key] = String(value)
    }
  }
  return drafts
}

/** the pick that keeps their answer, in a list that must name every row */
export const KEEP_THEIRS = '\u0000keep'
