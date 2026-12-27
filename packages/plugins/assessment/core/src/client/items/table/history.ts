import { begun, type Steps } from '@qualy/ui/undo-steps'
import type { ScoreTable } from '../../../scoring/score-table.ts'
import { laidOut } from './edits.ts'

export { changedTo, redone, undone } from '@qualy/ui/undo-steps'

/** the table as it lies there, paper included, and what was done to it */
export type Desk = Steps<ScoreTable>

/** a table laid out to be worked on, with nothing done to it yet */
export const openedWith = (table: ScoreTable): Desk => begun(laidOut(table))
