// The amount a table gives, as it is executed. Pure, and read on both sides.

type Amounts = Readonly<Record<string, string | Readonly<Record<string, string>>>>

/** the table as it is executed */
export interface FrozenTable {
  /** the parameters that pick an amount, the rows' first */
  readonly by: readonly string[]
  readonly amounts: Amounts
}

/** the amount one set of determinations picks, or nothing where the table has no such cell */
export const picked = (
  { by, amounts }: FrozenTable,
  input: Readonly<Record<string, unknown>>,
): string | undefined => {
  let at: string | Amounts | undefined = amounts
  for (const parameter of by) {
    const value = input[parameter]
    if (typeof value !== 'string' || typeof at !== 'object' || !Object.hasOwn(at, value)) {
      return undefined
    }
    at = at[value]
  }
  return typeof at === 'string' ? at : undefined
}
