import { useEffect, useMemo, useState } from 'react'
import type { RowPicks } from '../table/ClaimsTable.tsx'

// The rows somebody takes together, to do one thing with all of them.
//
// They are kept from page to page, each as it was last read, and let go of
// once the list is of something else: what cannot be seen is not acted on.

export function usePicks<Row>(
  rows: readonly Row[],
  {
    keyOf,
    nameOf,
    scope,
  }: {
    keyOf: (row: Row) => string
    nameOf: (row: Row) => string
    /** what the list is of; another word for it, another list */
    scope: string
  },
) {
  const [taken, setTaken] = useState<ReadonlyMap<string, Row>>(new Map())
  useEffect(() => setTaken(new Map()), [scope])
  // a claim that has moved on while it was taken is acted on as it stands now
  const picked = useMemo(() => {
    const fresh = new Map(rows.map((row) => [keyOf(row), row]))
    return new Map([...taken].map(([key, row]) => [key, fresh.get(key) ?? row]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, taken])
  const here = rows.filter((row) => picked.has(keyOf(row))).length
  const all = rows.length > 0 && here === rows.length
  const picks: RowPicks<Row> = {
    has: (row) => picked.has(keyOf(row)),
    nameOf,
    toggle: (row) => {
      const next = new Map(picked)
      if (!next.delete(keyOf(row))) next.set(keyOf(row), row)
      setTaken(next)
    },
    all,
    some: here > 0,
    toggleAll: () => {
      const next = new Map(picked)
      for (const row of rows)
        if (all) next.delete(keyOf(row))
        else next.set(keyOf(row), row)
      setTaken(next)
    },
  }
  return { picks, picked: [...picked.values()], drop: () => setTaken(new Map()) }
}
