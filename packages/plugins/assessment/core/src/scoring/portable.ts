import type { NormalizedAtomicSchema, NormalizedInputSchema } from '@qualy/value-schema'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'
import { validateValue } from '@qualy/value-schema/validate'
import { formatAmount, scaledAmount } from './amount.ts'
import { inputOf } from './input.ts'
import {
  canonicalRecognition,
  judgeRecognition,
  type RecognitionIssue,
  type RecognitionValues,
} from './judging.ts'
import type { ParameterBinding } from './plan.ts'

// What a determination comes to, worked out on the page it is set on.
//
// The same steps the server takes before it decides (review/deciding/preview.ts),
// made of the same parts: held to every contract it has to satisfy, told to
// the calculator, and its answer read. It is only ever shown. What is
// written down is what the server works out when the decision reaches it.

export interface ReviewRule {
  /** every set of recognitions it has to be one of: the round's own, and the question's as it stands now */
  readonly admits: readonly Readonly<Record<string, NormalizedAtomicSchema>>[]
  readonly materialRange: { readonly start: string; readonly end: string }
  readonly parameters: Readonly<Record<string, ParameterBinding>>
  readonly inputSchema: NormalizedInputSchema
  readonly calculator: {
    readonly ref: string
    /** the identity of the arithmetic: questions that share it share the calculator */
    readonly key: string
  }
}

export type Told =
  | { readonly kind: 'issues'; readonly issues: readonly RecognitionIssue[] }
  | { readonly kind: 'input'; readonly input: Record<string, unknown> }
  /** it holds everywhere and still is no input: something here is not what the server has */
  | { readonly kind: 'unclear' }

/** what the calculator is told of these values, or what keeps them from being any */
export const toldBy = (rule: ReviewRule, values: RecognitionValues): Told => {
  for (const admitted of rule.admits) {
    const issues = judgeRecognition(admitted, values, rule.materialRange)
    if (issues.length > 0) return { kind: 'issues', issues }
  }
  const input = inputOf(rule.parameters, canonicalRecognition(rule.admits[0] ?? {}, values))
  return validateValue(rule.inputSchema, input).length > 0
    ? { kind: 'unclear' }
    : { kind: 'input', input }
}

/** an amount as the platform spells them; null for what is no score */
export const spelledAmount = (amount: string): string | null =>
  validateValue(SCORE_AMOUNT_SCHEMA, amount).length > 0 ? null : formatAmount(scaledAmount(amount))
