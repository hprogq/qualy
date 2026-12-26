import type { ParameterBinding } from './plan.ts'

/**
 * The calculator's input for one entry, assembled from the plan alone.
 *
 * Constants come from the plan verbatim; recognized values come from the
 * entry's recognition, under the recognition id the plan named.
 */
export const inputOf = (
  parameters: Readonly<Record<string, ParameterBinding>>,
  recognition: Readonly<Record<string, unknown>>,
): Record<string, unknown> => {
  // parameter names come from a calculator contract and recognition ids from
  // a stored plan: a null prototype so neither can reach `constructor` or
  // assign through `__proto__` on the way into the arithmetic
  const input: Record<string, unknown> = Object.create(null)
  for (const [parameter, binding] of Object.entries(parameters)) {
    input[parameter] =
      binding.kind === 'constant'
        ? binding.value
        : Object.hasOwn(recognition, binding.recognitionId)
          ? recognition[binding.recognitionId]
          : undefined
  }
  return input
}
