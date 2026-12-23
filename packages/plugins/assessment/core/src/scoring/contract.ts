import { canonicalizeInputSchema } from '@qualy/value-schema'
import { hashCanonicalJson } from '@qualy/value-schema/hash'

/**
 * The identity of a contract: what a calculator needs, by its meaning alone.
 * Deliberately NOT `hashCanonicalJson(schema)` - the canonical form strips
 * annotations, so renaming a parameter's label leaves every frozen plan that
 * cites this contract exactly where it was. What a calculator answers with is
 * the same for all of them, a score amount, and says nothing about one.
 */
export const contractHashOf = (contract: {
  readonly inputSchema: Parameters<typeof canonicalizeInputSchema>[0]
}): string => hashCanonicalJson(canonicalizeInputSchema(contract.inputSchema))
