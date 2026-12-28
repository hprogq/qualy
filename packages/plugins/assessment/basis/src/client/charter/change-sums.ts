import type { ComparedClause } from '../api.ts'

/** how many clauses are changed, new and gone */
export const sumsOf = (changes: readonly ComparedClause[]) => ({
  changed: changes.filter(({ was, now }) => was !== null && now !== null).length,
  added: changes.filter(({ was }) => was === null).length,
  removed: changes.filter(({ now }) => now === null).length,
})
