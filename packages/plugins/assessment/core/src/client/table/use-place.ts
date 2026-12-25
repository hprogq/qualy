import { useMemo } from 'react'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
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
    return {
      place,
      go,
      toggle: (column: string, value: string) =>
        go({ filter: toggled(place.filter, column, value) }),
      narrow: (column: string, chosen: Chosen) =>
        go({ filter: { ...place.filter, [column]: chosen } }),
      clear: (column: string) => go({ filter: cleared(place.filter, column) }),
      clearAll: () => go({ search: '', filter: {}, unitId: null }),
    }
  }, [place, update])
}

export type TableMoves = ReturnType<typeof useTablePlace>
