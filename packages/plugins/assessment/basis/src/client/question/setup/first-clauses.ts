import { partsOf } from '../../../charters/clause-parts.ts'
import type { BoundClause } from '../use-bound.ts'

/** as many clauses of a charter as are read before the rest are asked for */
const SHOWN = 6

/** the first words of a clause: what a table in it says is read in the window */
export const briefOf = (body: string): string =>
  partsOf(body)
    .map((part) =>
      part.kind === 'text' ? part.text : part.rows.map((row) => row.join(' ')).join('\u3000'),
    )
    .join(' ')
    .slice(0, 400)

/** some clauses of a charter: the first of them, or all once somebody asks or one of the rest was refused */
export const firstOf = (
  clauses: readonly BoundClause[],
  every: boolean,
  refused: ReadonlySet<string>,
): readonly BoundClause[] =>
  every || clauses.length <= SHOWN + 1 || clauses.slice(SHOWN).some(({ id }) => refused.has(id))
    ? clauses
    : clauses.slice(0, SHOWN)
