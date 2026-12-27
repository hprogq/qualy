import { lineageOf, type TableUnit } from '@qualy/web-table/unit-lines'
import { type UnitTree, useUnitTree } from '@qualy/web-table/use-unit-tree'
import type { Roster } from './use-roster.ts'
import * as m from '#messages'

// The units the people of a round stand in, as its page speaks of them.

const NOBODY: readonly TableUnit[] = []

/** what the list of everybody is called to this reader */
export const wholeName = ({ runs, contents }: Pick<Roster, 'runs' | 'contents'>): string => {
  if (runs) return m.people_all()
  // whoever answers for one unit is shown that unit, and no more than it
  const units = contents.data?.units ?? []
  const stood = units.filter(({ many }) => many > 0)
  return stood.length === 1 ? stood[0]!.name : m.people_yours()
}

/** the round's units as a tree, for whichever list of them is on the page */
export const useRosterUnits = ({ contents, place }: Roster): UnitTree =>
  useUnitTree(contents.data?.units ?? NOBODY, place.table.unitId)

/** the unit whose people are listed, and the ones above it */
export const unitOpen = ({ place, contents }: Roster) => {
  const { unitId } = place.table
  if (unitId === null || place.tab === 'changes') return null
  const known = new Map((contents.data?.units ?? []).map((unit) => [unit.id, unit]))
  const line = lineageOf(known, unitId)
  // one the round has nobody at any more, or never had, is still what was asked for
  return {
    name: line.at(-1)?.name ?? m.people_unitAsked(),
    above: line.slice(0, -1).map(({ name }) => name),
  }
}
