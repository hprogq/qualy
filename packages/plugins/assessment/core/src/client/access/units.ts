import { useMemo } from 'react'
import { lineageOf, type TableUnit } from '@qualy/web-table/unit-lines'
import { type UnitTree, useUnitTree } from '@qualy/web-table/use-unit-tree'
import type { Staff } from './use-staff.ts'
import * as m from '#messages'

// The units of a round as the page of its staff speaks of them. Each says how
// many people hold something at it or under it, whoever answers for more than
// it left to the units above.

const NONE: readonly TableUnit[] = []

export const useStaffUnits = ({ contents, place }: Staff): UnitTree => {
  const units = contents.data?.units
  return useUnitTree(
    // everybody is told at every unit above theirs as well, so a unit's own
    // number is that of its whole branch
    useMemo(
      () => units?.map((unit): TableUnit => ({ ...unit, within: unit.many })) ?? NONE,
      [units],
    ),
    place.unitId,
  )
}

/** the unit whose staff is listed, and the ones above it */
export const unitOpen = ({ place, contents }: Pick<Staff, 'place' | 'contents'>) => {
  const { unitId, tab } = place
  if (unitId === null || tab === 'acts') return null
  const known = new Map((contents.data?.units ?? []).map((unit) => [unit.id, unit]))
  const line = lineageOf(known, unitId)
  return {
    // one the round has nobody at any more is still what was asked for
    name: line.at(-1)?.name ?? m.people_unitAsked(),
    above: line.slice(0, -1).map(({ name }) => name),
  }
}

/** the units above one, outermost first; none for one the reader does not run */
export const unitsAbove = ({ contents }: Pick<Staff, 'contents'>, unitId: string | null) => {
  if (unitId === null) return []
  const known = new Map((contents.data?.units ?? []).map((unit) => [unit.id, unit]))
  return lineageOf(known, unitId)
    .slice(0, -1)
    .map(({ name }) => name)
}
