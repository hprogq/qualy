import { useEffect, useMemo, useRef, useState } from 'react'
import { MAX_PAGE_SIZE } from '@qualy/api-kit'
import type { RowPicks } from './ClaimsTable.tsx'

// The rows somebody takes together, to do one thing with all of them.
//
// They are kept from page to page, each as it was last read, and let go of
// once the list is of something else: what cannot be seen is not acted on.
// All a list finds are taken the same way, by reading its other pages first,
// so an act is always on rows that are known, and says how many they are.

/** as many rows as are taken together; a longer list is narrowed first */
export const TAKEN_MOST = 5_000
/** so many pages are read at the same time */
const ABREAST = 4

/** what reads the list again, a longer page at a time */
export type ReadRows<Row> = (page: {
  readonly page: string
  readonly limit: string
}) => Promise<{ readonly items: readonly Row[] }>

/** every row of a list, as many pages of it at the same time as may be */
const everyRow = async <Row>(total: number, read: ReadRows<Row>): Promise<readonly Row[]> => {
  const pages = Array.from({ length: Math.ceil(total / MAX_PAGE_SIZE) }, (_, at) => at + 1)
  const found: (readonly Row[])[] = []
  for (let at = 0; at < pages.length; at += ABREAST) {
    const read_ = pages
      .slice(at, at + ABREAST)
      .map((page) => read({ page: String(page), limit: String(MAX_PAGE_SIZE) }))
    found.push(...(await Promise.all(read_)).map(({ items }) => items))
  }
  return found.flat()
}

export function usePicks<Row>(
  rows: readonly Row[],
  {
    keyOf,
    nameOf,
    scope,
    list,
  }: {
    keyOf: (row: Row) => string
    nameOf: (row: Row) => string
    /** what the list is of; another word for it, another list */
    scope: string
    /** the whole of the list, for all of it to be taken */
    list?: { readonly total: number; readonly read: ReadRows<Row> } | undefined
  },
) {
  const [taken, setTaken] = useState<ReadonlyMap<string, Row>>(new Map())
  const [reading, setReading] = useState<'no' | 'yes' | 'failed'>('no')
  const now = useRef(scope)
  now.current = scope
  useEffect(() => {
    setTaken(new Map())
    setReading('no')
  }, [scope])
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
  const takeAll = () => {
    if (list === undefined) return
    setReading('yes')
    everyRow(list.total, list.read).then(
      (found) => {
        // another list was asked for while this one was read
        if (now.current !== scope) return
        setTaken(new Map(found.map((row) => [keyOf(row), row])))
        setReading('no')
      },
      () => {
        if (now.current === scope) setReading('failed')
      },
    )
  }
  return {
    picks,
    picked: [...picked.values()],
    drop: () => {
      setTaken(new Map())
      setReading('no')
    },
    /** offered once a whole page is taken and there is more of the list than that */
    rest:
      list !== undefined && all && list.total > picked.size
        ? { total: list.total, reading, take: takeAll }
        : null,
  }
}

/** all of a list on offer, for the bar that says what is taken */
export type RestOfList = NonNullable<ReturnType<typeof usePicks>['rest']>
