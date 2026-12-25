import type { GroupRow, Statement } from '@qualy/plugin-assessment/client/round'

// What of a statement the head of a result says: the total and the groups at
// the top of it, as the list of the others has them for columns.

export const groupsIn = ({ sections }: Statement): readonly GroupRow[] =>
  sections.flatMap(({ rows: [first] }) =>
    first?.kind === 'group' && first.depth === 0 ? [first] : [],
  )

export interface ScoreRow {
  /** the group; null for the total */
  readonly id: string | null
  readonly name: string
  readonly cents: number
  readonly fullCents: number | null
}

export const scoreRows = (statement: Statement, total: string): readonly ScoreRow[] => [
  { id: null, name: total, cents: statement.totalCents, fullCents: statement.fullCents },
  ...groupsIn(statement).map(({ id, name, cents, capCents }) => ({
    id,
    name,
    cents,
    fullCents: capCents,
  })),
]

/** how much of what can be had there is, from 0 to 1; null where it has no limit */
export const reachedOf = ({ cents, fullCents }: ScoreRow): number | null =>
  fullCents === null || fullCents <= 0 ? null : Math.min(1, Math.max(0, cents) / fullCents)
