/** a unit the people of a table stand at, or one above such a unit */
export interface TableUnit {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  /** whatever the table holds of the people who stand at it itself */
  readonly many: number
  /** and of everybody at it and below it */
  readonly within: number
}

export interface UnitLine extends TableUnit {
  readonly depth: number
}

/**
 * The units as the lines of their tree; they come in the order it is read in.
 * A unit everybody is under, which is no choice, is left out of it, unless the
 * whole of it is what is shown.
 */
export const unitLines = (units: readonly TableUnit[], whole = false): readonly UnitLine[] => {
  const depths = new Map<string, number>()
  let lines = units.map((unit): UnitLine => {
    const depth = unit.parentId === null ? 0 : (depths.get(unit.parentId) ?? -1) + 1
    depths.set(unit.id, depth)
    return { ...unit, depth }
  })
  while (
    !whole &&
    lines.length > 1 &&
    lines.filter((line) => line.depth === 0).length === 1 &&
    lines[0]!.many === 0
  )
    lines = lines.slice(1).map((line) => ({ ...line, depth: line.depth - 1 }))
  return lines
}

/**
 * The lines without the units that hold nobody but those of the one unit under
 * them, each of which is told over the unit it leads to instead: on a phone
 * they took a line each, and the lines under them the room of a level. `kept`
 * stands by itself whatever it holds.
 */
export const pathsJoined = <Line extends UnitLine & { readonly open: boolean | null }>(
  lines: readonly Line[],
  kept: string | null,
): readonly (Line & { readonly above: string })[] => {
  const joined: (Line & { readonly above: string })[] = []
  const under = new Map<string, number>()
  for (const { parentId } of lines)
    if (parentId !== null) under.set(parentId, (under.get(parentId) ?? 0) + 1)
  /** how deep each unit was that is left out, of those the line being looked at stands under */
  const left: number[] = []
  let above: string[] = []
  lines.forEach((line, at) => {
    while (left.length > 0 && left.at(-1)! >= line.depth) left.pop()
    const leads =
      line.open === true &&
      line.id !== kept &&
      under.get(line.id) === 1 &&
      lines[at + 1]?.within === line.within
    if (leads) {
      above.push(line.name)
      left.push(line.depth)
      return
    }
    joined.push({ ...line, depth: line.depth - left.length, above: above.join(' / ') })
    above = []
  })
  return joined
}

type Named = Pick<TableUnit, 'id' | 'name' | 'parentId'>

/** the units above one, the outermost first, and the unit itself last */
export const lineageOf = <Unit extends Named>(
  units: ReadonlyMap<string, Unit>,
  id: string,
): readonly Unit[] => {
  const line: Unit[] = []
  const met = new Set<string>()
  for (
    let at = units.get(id);
    at !== undefined && !met.has(at.id);
    at = units.get(at.parentId ?? '')
  ) {
    met.add(at.id)
    line.unshift(at)
  }
  return line
}

/**
 * What each unit is called where it stands by itself, away from the tree: its
 * name, and before it the one above that sets it apart where another unit has
 * the same - "Class 9" of 2022 beside "Class 9" of 2023.
 */
export const unitLabels = (units: readonly Named[]): ReadonlyMap<string, string> => {
  const byId = new Map(units.map((unit) => [unit.id, unit]))
  const alike = new Map<string, Named[]>()
  for (const unit of units) alike.set(unit.name, [...(alike.get(unit.name) ?? []), unit])
  const labels = new Map<string, string>()
  for (const [name, same] of alike) {
    if (same.length === 1) {
      labels.set(same[0]!.id, name)
      continue
    }
    const above = same.map(({ id }) => lineageOf(byId, id).slice(0, -1))
    same.forEach(({ id }, at) => {
      const others = new Set(
        above.flatMap((line, index) => (index === at ? [] : line.map((unit) => unit.name))),
      )
      // the nearest that no other of them is under, or the whole way down where none does
      const own = above[at]!.findLast((unit) => !others.has(unit.name))
      const before = own === undefined ? above[at]!.map((unit) => unit.name) : [own.name]
      labels.set(id, [...before, name].join(' / '))
    })
  }
  return labels
}
