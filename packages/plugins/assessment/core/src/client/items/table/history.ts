import type { ScoreTable } from '../../../scoring/score-table.ts'
import { laidOut } from './edits.ts'

// A table as it is being written, and the way back through what was done.
//
// A browser can take back what was typed into one box and nothing else, while
// a row deleted or a table pasted over another is just what somebody wants
// back. So the table keeps its own steps: everything typed into one cell is
// one of them, and so is every row, column, condition or paste.

const STEPS_MOST = 100

export interface Desk {
  /** the table as it lies there, paper included */
  readonly now: ScoreTable
  readonly past: readonly ScoreTable[]
  readonly ahead: readonly ScoreTable[]
  /** the cell the last step was typed into; the next letter in it is the same step */
  readonly typing: string | null
}

/** a table laid out to be worked on, with nothing done to it yet */
export const openedWith = (table: ScoreTable): Desk => ({
  now: laidOut(table),
  past: [],
  ahead: [],
  typing: null,
})

export const changedTo = (desk: Desk, next: ScoreTable, typing: string | null = null): Desk =>
  next === desk.now
    ? desk
    : {
        now: next,
        past:
          typing !== null && typing === desk.typing
            ? desk.past
            : [...desk.past, desk.now].slice(-STEPS_MOST),
        ahead: [],
        typing,
      }

export const undone = (desk: Desk): Desk => {
  const last = desk.past.at(-1)
  return last === undefined
    ? desk
    : { now: last, past: desk.past.slice(0, -1), ahead: [desk.now, ...desk.ahead], typing: null }
}

export const redone = (desk: Desk): Desk => {
  const [next, ...ahead] = desk.ahead
  return next === undefined
    ? desk
    : { now: next, past: [...desk.past, desk.now], ahead, typing: null }
}
