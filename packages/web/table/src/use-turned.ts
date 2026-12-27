import { useState } from 'react'

// Ticks that were turned and are not saved yet, each by the row and the column
// it is in: turned back, it is no change any more.

const keyOf = (row: string, col: string) => `${row}|${col}`

export const useTurned = () => {
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set())
  return {
    count: turned.size,
    has: (row: string, col: string) => turned.has(keyOf(row, col)),
    /** the row and the column of each, in the order they were turned in */
    pairs: [...turned].map((key) => key.split('|') as [row: string, col: string]),
    turn: (row: string, col: string) =>
      setTurned((now) => {
        const next = new Set(now)
        if (!next.delete(keyOf(row, col))) next.add(keyOf(row, col))
        return next
      }),
    drop: () => setTurned(new Set()),
  }
}

export type Turned = ReturnType<typeof useTurned>
