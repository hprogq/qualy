import { keepPreviousData } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import type { RosterView } from '../../roster/roster-view.ts'
import { unitPathOf } from '../../roster/unit-path.ts'
import type { UnitSaid } from './model.ts'

/**
 * The units the people this list can show were admitted from: the tree the
 * list is narrowed by, and the names of each row's unit. Read through this
 * page's own door and over the standing the list is filtered to, so the tree
 * holds no unit whose list comes back empty, and every row's units are in it.
 */
export const useRosterUnits = (batchId: string, view: RosterView) => {
  const query = useApiQuery(assessmentApi)
  const units = useQuery({
    ...query.assessment.listRosterUnits.queryOptions({
      params: { batchId },
      query: { reading: 'accounts', status: view.status === '' ? 'all' : view.status },
    }),
    placeholderData: keepPreviousData,
  })
  const byUnit = useMemo(
    () => new Map((units.data?.units ?? []).map((unit) => [unit.id, unit])),
    [units.data],
  )
  // The unit the list is narrowed to can fall out of the tree: the tree is
  // read over the standing the list shows, and a unit with nobody of that
  // standing is not in it. The narrowing stays - the list answers the
  // question that was asked - and is said, by the name it had, with a way
  // to drop it, since the tree no longer offers one.
  const named = useRef(new Map<string, string>())
  useEffect(() => {
    for (const unit of units.data?.units ?? []) named.current.set(unit.id, unit.name)
  }, [units.data])
  return {
    all: units.data?.units ?? [],
    loading: units.isPending,
    /** a row's unit, said the way the heading over that person's account says it */
    pathOf: (lineage: readonly { nodeId: string }[]): UnitSaid =>
      units.data === undefined
        ? { steps: [], path: '', unknown: 0 }
        : unitPathOf(lineage, (nodeId) => byUnit.get(nodeId)?.name),
    /** what the unit the list is narrowed to is called; undefined where nobody said */
    chosenName:
      view.unit === '' ? undefined : (byUnit.get(view.unit)?.name ?? named.current.get(view.unit)),
    offTree:
      view.unit !== '' &&
      units.data !== undefined &&
      !units.isPlaceholderData &&
      !byUnit.has(view.unit),
  }
}
