import { useState } from 'react'

// Ticks where a row may also be open to whatever there is, the kinds yet to be
// made included: changes of both that are not saved yet, and what the row
// comes to with them.
//
// A row that is open shows every tick. One taken away from it makes it a list
// of the others, and saying again that it is open clears what was said tick by
// tick.

const keyOf = (row: string, col: string) => `${row}|${col}`

export type Pair = readonly [row: string, col: string]

export const useListOrAny = ({
  every,
  wasOpen,
  was,
}: {
  /** all there is to tick in a row */
  every: readonly string[]
  /** whether a row is saved as open */
  wasOpen: (row: string) => boolean
  /** whether a pair is saved as ticked, in a row that is a list */
  was: (row: string, col: string) => boolean
}) => {
  const [{ turned, switched }, set] = useState<{
    readonly turned: ReadonlySet<string>
    readonly switched: ReadonlyMap<string, boolean>
  }>({ turned: new Set(), switched: new Map() })
  const pairs = [...turned].map((key) => key.split('|') as unknown as Pair)
  const stood = (row: string, col: string) => wasOpen(row) || was(row, col)
  const open = (row: string) =>
    switched.get(row) ?? (wasOpen(row) && !pairs.some(([one]) => one === row))
  const on = (row: string, col: string) =>
    open(row) || stood(row, col) !== turned.has(keyOf(row, col))
  return {
    count: turned.size + switched.size,
    /** whether anything of the row was changed */
    touched: (row: string) => switched.has(row) || pairs.some(([one]) => one === row),
    open,
    on,
    moved: (row: string, col: string) => on(row, col) !== stood(row, col),
    turn: (row: string, col: string) =>
      set((now) => {
        const next = new Set(now.turned)
        if (now.switched.get(row) !== true) {
          if (!next.delete(keyOf(row, col))) next.add(keyOf(row, col))
          return { ...now, turned: next }
        }
        // open to anything a moment ago, and to anything but this from here on
        for (const one of every) if ((one !== col) !== stood(row, one)) next.add(keyOf(row, one))
        return {
          turned: next,
          switched: new Map([...now.switched].filter(([held]) => held !== row)),
        }
      }),
    turnOpen: (row: string) =>
      set((now) => {
        const next = new Map([...now.switched].filter(([held]) => held !== row))
        const opens = !open(row)
        if (opens !== wasOpen(row)) next.set(row, opens)
        return {
          turned: new Set([...now.turned].filter((key) => !key.startsWith(`${row}|`))),
          switched: next,
        }
      }),
    allow: pairs.filter(([row, col]) => !stood(row, col)),
    forbid: pairs.filter(([row, col]) => stood(row, col)),
    switched: [...switched] as readonly (readonly [row: string, on: boolean])[],
    drop: () => set({ turned: new Set(), switched: new Map() }),
  }
}

export type ListOrAny = ReturnType<typeof useListOrAny>
