import { IN_MATERIAL_RANGE, type NormalizedAtomicSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import { canonicalizeValues } from '@qualy/value-schema/values'
import { MAX_ISSUES, TRUNCATED } from '../issues.ts'

// Whether a determination is one its contract admits, and how it is spelled
// then. Read on both sides: the server before anything is decided, and the
// page of whoever is deciding while they still are.

export type RecognitionValues = Readonly<Record<string, unknown>>

export interface RecognitionIssue {
  /** the recognition this is about; '' when it is about the set itself */
  readonly recognitionId: string
  readonly reason: string
}

/**
 * Judge a candidate against the frozen contract; an empty list means it is
 * a complete and legal determination.
 */
export const judgeRecognition = (
  schemas: Readonly<Record<string, NormalizedAtomicSchema>>,
  candidate: unknown,
  /**
   * The round's material window, where the caller knows it.
   *
   * A date field may say the window binds it (`IN_MATERIAL_RANGE`), and only
   * a caller holding the round can answer that: the schema itself carries no
   * dates from the batch. Callers without a round leave it out, and the flag
   * simply does not fire there.
   */
  materialRange?: { readonly start: string; readonly end: string },
): readonly RecognitionIssue[] => {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return [{ recognitionId: '', reason: 'not-an-object' }]
  }
  const values = candidate as Record<string, unknown>
  const issues: RecognitionIssue[] = []
  for (const [recognitionId, schema] of Object.entries(schemas)) {
    if (!Object.hasOwn(values, recognitionId)) {
      issues.push({ recognitionId, reason: 'missing' })
      continue
    }
    const wrong = validateValue(schema, values[recognitionId])
    if (wrong.length > 0) {
      issues.push({ recognitionId, reason: wrong[0]!.reason })
      continue
    }
    // the half-open end the batch stores: the last legal day is the one
    // before it, exactly as a filed date is held
    const given = values[recognitionId]
    if (
      materialRange !== undefined &&
      (schema as { [IN_MATERIAL_RANGE]?: boolean })[IN_MATERIAL_RANGE] === true &&
      typeof given === 'string' &&
      (given < materialRange.start || given >= materialRange.end)
    ) {
      issues.push({ recognitionId, reason: 'out-of-material-range' })
    }
  }
  for (const recognitionId of Object.keys(values)) {
    if (Object.hasOwn(schemas, recognitionId)) continue
    issues.push({ recognitionId, reason: 'unknown' })
    // a determination is whatever its caller sent: past the bound, naming
    // more keys only makes the answer bigger
    if (issues.length > MAX_ISSUES) break
  }
  return issues.length <= MAX_ISSUES
    ? issues
    : [...issues.slice(0, MAX_ISSUES), { recognitionId: '', reason: TRUNCATED }]
}

/**
 * A determination spelled the one way its contract says it means.
 *
 * Everything downstream - comparing, hashing, storing - goes through here
 * first, so `"3.0"` and `"3.00"` are one determination rather than two that
 * happen to score the same. Storing the canonical form matters as much as
 * hashing it: a value written one way and read back another would make the
 * hash a fact about the writer instead of about the determination.
 */
export const canonicalRecognition = (
  schemas: Readonly<Record<string, NormalizedAtomicSchema>>,
  values: RecognitionValues,
): RecognitionValues => canonicalizeValues(schemas, values)
