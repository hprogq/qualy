/** a unit the people of a table stand at, or one above such a unit */
export interface TableUnit {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  /** the claims of the people who stand at it itself */
  readonly many: number
}

export interface UnitLine extends TableUnit {
  readonly depth: number
  /** the claims of everybody at it and below it */
  readonly within: number
}

/**
 * The units as the lines of their tree, each with what it and those under it
 * hold. A unit everybody is under, which is no choice, is left out of it.
 */
export const unitLines = (units: readonly TableUnit[]): readonly UnitLine[] => {
  const known = new Set(units.map((unit) => unit.id))
  const under = new Map<string | null, TableUnit[]>()
  for (const unit of units) {
    const parent = unit.parentId !== null && known.has(unit.parentId) ? unit.parentId : null
    under.set(parent, [...(under.get(parent) ?? []), unit])
  }
  const walk = (parent: string | null, depth: number): UnitLine[] =>
    (under.get(parent) ?? []).flatMap((unit) => {
      const below = walk(unit.id, depth + 1)
      const within =
        unit.many +
        below.filter((one) => one.depth === depth + 1).reduce((n, one) => n + one.within, 0)
      return [{ ...unit, depth, within }, ...below]
    })
  let lines = walk(null, 0)
  while (
    lines.length > 1 &&
    lines.filter((line) => line.depth === 0).length === 1 &&
    lines[0]!.many === 0
  )
    lines = lines.slice(1).map((line) => ({ ...line, depth: line.depth - 1 }))
  return lines
}
