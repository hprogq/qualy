import type { ComparedClause } from '../api.ts'

/** how many clauses are changed, new and gone */
export const sumsOf = (changes: readonly Pick<ComparedClause, 'how'>[]) => {
  const many = (which: ComparedClause['how']) => changes.filter(({ how }) => how === which).length
  return { changed: many('changed'), added: many('added'), removed: many('removed') }
}
