import { canonicalizeAtomicSchema, canonicalizeInputSchema } from '@qualy/value-schema'
import { hashCanonicalJson } from '@qualy/value-schema/hash'

/**
 * The identity of a contract: the two schemas' semantic bodies, and nothing
 * else. Deliberately NOT `hashCanonicalJson(schemas)` - the canonical forms
 * strip annotations, so renaming a parameter's label leaves every frozen
 * plan that cites this contract exactly where it was.
 */
export const contractHashOf = (contract: {
  readonly inputSchema: Parameters<typeof canonicalizeInputSchema>[0]
  readonly outputSchema: Parameters<typeof canonicalizeAtomicSchema>[0]
}): string =>
  hashCanonicalJson([
    canonicalizeInputSchema(contract.inputSchema),
    canonicalizeAtomicSchema(contract.outputSchema),
  ])
