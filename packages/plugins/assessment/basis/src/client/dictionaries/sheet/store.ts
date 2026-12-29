import { type Changes, changesOf, type Kept, keptOf, keptWith, nothingIn } from './changes.ts'
import type { Row, Sheet } from './state.ts'

// A list that is being written in, for as long as its page is open: what it
// is now, what it was before each act, and what of it the server has.

/** which state of the list the page was read from, handed back as it is saved */
export interface Stand {
  readonly editionId: string
  readonly revision: number
}

export interface Moment {
  readonly sheet: Sheet
  /** something in it has not been saved */
  readonly unsaved: boolean
  readonly undoable: boolean
  readonly redoable: boolean
}

/** as many acts as can be taken back */
const STEPS = 200

export interface SheetStore {
  readonly get: () => Moment
  readonly subscribe: (on: () => void) => () => void
  /** does something to the list; one that comes to nothing is no act */
  readonly act: (to: (sheet: Sheet) => Sheet) => void
  readonly undo: () => void
  readonly redo: () => void
  readonly stand: () => Stand
  readonly changes: () => Changes
  /** a part of what was changed is with the server */
  readonly keep: (part: Changes, stand: Stand) => void
  /** what it says now is in force */
  readonly issued: () => void
  /** how many rows of the edition in force are not in it any more */
  readonly removed: () => number
}

export const createSheetStore = (
  first: Sheet,
  stand: Stand,
  /** how many rows of the edition in force were not in it any more as it was read */
  gone: number,
): SheetStore => {
  let past: readonly Sheet[] = []
  let future: readonly Sheet[] = []
  let kept: Kept = keptOf(first)
  let from = stand
  let missing = gone
  let inForce = new Set(first.rows.flatMap(({ key, was }) => (was ? [key] : [])))
  let now: Moment = { sheet: first, unsaved: false, undoable: false, redoable: false }
  const listeners = new Set<() => void>()
  const show = (sheet: Sheet) => {
    now = {
      sheet,
      unsaved: sheet.imports.length > 0 || !nothingIn(changesOf(kept, sheet)),
      undoable: past.length > 0,
      redoable: future.length > 0,
    }
    for (const listener of listeners) listener()
  }
  const issuedRow = ({ was: _, ...row }: Row): Row => ({ ...row, was: row.cells })
  return {
    get: () => now,
    subscribe: (on) => {
      listeners.add(on)
      return () => listeners.delete(on)
    },
    act: (to) => {
      const next = to(now.sheet)
      if (next === now.sheet) return
      past = [...past, now.sheet].slice(-STEPS)
      future = []
      show(next)
    },
    undo: () => {
      const before = past.at(-1)
      if (before === undefined) return
      past = past.slice(0, -1)
      future = [now.sheet, ...future]
      show(before)
    },
    redo: () => {
      const [after, ...others] = future
      if (after === undefined) return
      past = [...past, now.sheet]
      future = others
      show(after)
    },
    stand: () => from,
    changes: () => changesOf(kept, now.sheet),
    keep: (part, next) => {
      from = next
      kept = keptWith(kept, part)
      // the files went with the first part of it, whatever is done from here on
      const settled = (sheet: Sheet) =>
        sheet.imports.length === 0 ? sheet : { ...sheet, imports: [] }
      past = past.map(settled)
      future = future.map(settled)
      show(settled(now.sheet))
    },
    issued: () => {
      const rows = now.sheet.rows.map(issuedRow)
      past = []
      future = []
      missing = 0
      inForce = new Set(rows.map(({ key }) => key))
      const sheet = { ...now.sheet, rows }
      kept = keptOf(sheet)
      show(sheet)
    },
    removed: () => {
      const there = new Set(now.sheet.rows.map(({ key }) => key))
      let many = missing
      for (const key of inForce) if (!there.has(key)) many += 1
      return many
    },
  }
}
