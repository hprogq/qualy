import type { BoundClause } from './use-bound.ts'

/** a charter a question goes by, with the clauses of it */
export interface CitedCharter {
  readonly id: string
  readonly title: string
  readonly code: string | null
  readonly withdrawn: boolean
  readonly edition: BoundClause['edition']
  /** the edition in force, where that is a later one and nobody has decided about it yet */
  readonly later: {
    readonly id: string
    readonly number: number
    readonly label: string | null
    readonly publishedAt: string | null
  } | null
  /** how many of them are otherwise in it */
  readonly changed: number
  readonly clauses: readonly BoundClause[]
}

/** the charters among some clauses, in the order they come in */
export const citedIn = (clauses: readonly BoundClause[]): readonly CitedCharter[] =>
  [...new Set(clauses.map(({ charterId }) => charterId))].map((id) => {
    const own = clauses.filter(({ charterId }) => charterId === id)
    const [first] = own
    const later = own.find((one) => one.later !== null)?.later ?? null
    return {
      id,
      title: first!.charter,
      code: first!.code,
      withdrawn: first!.withdrawn,
      edition: own.reduce(
        (oldest, { edition }) => (edition.number < oldest.number ? edition : oldest),
        first!.edition,
      ),
      later,
      changed: own.filter((one) => one.later !== null && one.later.how !== 'same').length,
      clauses: own,
    }
  })
