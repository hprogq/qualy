/** JSON with every object's keys in one order: a database does not keep the one they had */
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held).sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0)),
        )
      : held,
  )
