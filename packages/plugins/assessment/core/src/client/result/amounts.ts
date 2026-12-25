// Amounts of an account, and what a question can come to by its own rule.
//
// Carried as whole hundredths. The scorer already quantizes every line to two
// places (§16), so hundredths are exact here and a sum of them is the figure
// the scorer printed, never a float that is a cent out.

/** an amount in whole hundredths */
export const centsOf = (value: string | number | null | undefined): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0
}

/** whole hundredths back into the two places a ledger speaks with */
export const twoPlaces = (cents: number): string => (cents / 100).toFixed(2)

/** a question, as far as its rule says what it can come to */
interface Ruled {
  readonly status: string
  readonly currentRevision: { readonly scoringConfig?: unknown } | null
}

const scoringOf = (item: Ruled) =>
  item.currentRevision?.scoringConfig as
    | { calculator?: { config?: { value?: unknown } } }
    | null
    | undefined

/** the flat amount the question's rule names, if it names one */
export const flatAmountOf = (item: Ruled): string | null => {
  const value = scoringOf(item)?.calculator?.config?.value
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null
}

/**
 * Whether a question can only ever take away, by its own rule rather than by
 * what it has come to so far: a withdrawn question adds nothing, and a flat
 * amount of zero or less can only deduct. Anything else - a positive amount,
 * a formula - may add, and how much is not written anywhere a reader can see.
 */
export const onlyTakesAway = (item: Ruled): boolean => {
  if (item.status === 'voided') return true
  const flat = flatAmountOf(item)
  if (flat === null) return false
  const amount = Number(flat)
  return Number.isFinite(amount) && amount <= 0
}
