import { useMemo, useState } from 'react'
import type { RowPicks } from '@qualy/web-table/data-table'
import { usePicks } from '@qualy/web-table/use-picks'

// Rows somebody takes together, one by one or everything a list finds.
//
// Everything is told to the server as what finds it, less the few that were
// let go of again: a list may be longer than anything could name.

export interface Taken<Row, Filter> {
  readonly many: number
  /** the ones of them that are known: all of those named, or the page of everything */
  readonly known: readonly Row[]
  readonly ids: readonly string[]
  /** what finds all of them, and which of those are left out; null where they were named */
  readonly every: { readonly filter: Filter; readonly except: readonly string[] } | null
}

export const useStaffPicks = <Row, Filter>({
  rows,
  total,
  filter,
  idOf,
  nameOf,
  may = () => true,
}: {
  rows: readonly Row[]
  total: number
  filter: Filter
  idOf: (row: Row) => string
  nameOf: (row: Row) => string
  /** whether anything can be done about one at all */
  may?: (row: Row) => boolean
}) => {
  const scope = JSON.stringify(filter)
  const able = rows.filter(may)
  const one = usePicks(able, { keyOf: idOf, nameOf, scope })
  const [taken, setTaken] = useState<{
    readonly scope: string
    readonly except: ReadonlySet<string>
  } | null>(null)
  // of another list nothing is taken any more
  const every = taken !== null && taken.scope === scope ? taken : null
  const picks = useMemo((): RowPicks<Row> => {
    if (every === null) return one.picks
    const has = (row: Row) => may(row) && !every.except.has(idOf(row))
    const here = able.filter(has).length
    return {
      has,
      nameOf,
      toggle: (row) => {
        const except = new Set(every.except)
        if (!except.delete(idOf(row))) except.add(idOf(row))
        setTaken({ scope, except })
      },
      all: able.length > 0 && here === able.length,
      some: here > 0,
      toggleAll: () => setTaken(null),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [every, one.picks, rows])
  const chosen: Taken<Row, Filter> | null =
    every !== null
      ? {
          many: total - every.except.size,
          known: able.filter((row) => !every.except.has(idOf(row))),
          ids: [],
          every: { filter, except: [...every.except] },
        }
      : one.picked.length === 0
        ? null
        : {
            many: one.picked.length,
            known: one.picked,
            ids: one.picked.map(idOf),
            every: null,
          }
  return {
    picks,
    chosen: chosen === null || chosen.many <= 0 ? null : chosen,
    drop: () => {
      one.drop()
      setTaken(null)
    },
    /** takes everything the list finds; there once a whole page is taken and there is more than that */
    takeAll:
      every === null && one.picks.all && total > rows.length
        ? () => {
            one.drop()
            setTaken({ scope, except: new Set() })
          }
        : null,
  }
}
