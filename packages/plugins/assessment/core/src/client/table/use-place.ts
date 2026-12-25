import { useMemo } from 'react'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { movedColumn } from '../../claims-table/columns.ts'
import { type Chosen, cleared, placeChange, placeOf, type TablePlace, toggled } from './place.ts'

/** where a table stands, and every way of moving in it */
export const useTablePlace = () => {
  const [q] = usePageQueryState('q')
  const [f] = usePageQueryState('f')
  const [sort] = usePageQueryState('sort')
  const [unit] = usePageQueryState('unit')
  const [page] = usePageQueryState('page')
  const [cols] = usePageQueryState('cols')
  const update = usePageQueryUpdate()
  const place = useMemo(() => {
    const said: Record<string, string> = { q, f, sort, unit, page, cols }
    return placeOf((key) => said[key])
  }, [q, f, sort, unit, page, cols])
  return useMemo(() => {
    const go = (next: Partial<TablePlace>) => update(placeChange(next))
    /** a column narrowed to nothing in particular, however it was narrowed */
    const without = (filter: TablePlace['filter'], column: string) =>
      cleared(cleared(filter, column), movedColumn(column))
    return {
      place,
      go,
      /**
       * Which columns are shown, null for the usual ones. One that is left
       * out takes with it what it was narrowed to and the order it gave: what
       * cannot be seen narrows nothing.
       */
      show: (fields: readonly string[] | null, gone: readonly string[]) => {
        const filter = gone.reduce(without, place.filter)
        const same = Object.keys(filter).length === Object.keys(place.filter).length
        go({
          fields,
          ...(same ? { page: place.page } : { filter }),
          ...(place.sort !== null && gone.includes(place.sort.column) ? { sort: null } : {}),
        })
      },
      toggle: (column: string, value: string) =>
        go({ filter: toggled(place.filter, column, value) }),
      narrow: (column: string, chosen: Chosen) =>
        go({ filter: { ...place.filter, [column]: chosen } }),
      clear: (column: string) => go({ filter: without(place.filter, column) }),
      clearAll: () => go({ search: '', filter: {}, unitId: null }),
    }
  }, [place, update])
}

export type TableMoves = ReturnType<typeof useTablePlace>
