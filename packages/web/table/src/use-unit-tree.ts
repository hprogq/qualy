import { useMemo, useState } from 'react'
import { lineageOf, type TableUnit, type UnitLine, unitLines } from './unit-lines.ts'

/** as many units as stand open all at once; past that only the way to the chosen one does */
const ALL_OPEN = 120
/** as many as a search among them lists */
const FOUND = 60

export interface TreeLine extends UnitLine {
  /** whether it has units of its own below it that are drawn; null where it has none */
  readonly open: boolean | null
  readonly onTurn: () => void
}

/** a unit found by its name, with the ones above it to tell it from another of that name */
export interface FoundUnit extends TableUnit {
  readonly above: string
}

/**
 * Units as a tree that folds, and as a list of the ones a few words name. A
 * round may have hundreds of them, sixteen levels down. `chosen` stand in the
 * open whatever else is folded.
 */
export const useUnitTree = (
  units: readonly TableUnit[],
  chosen: string | null | readonly string[],
  {
    whole = false,
    atFirst,
  }: {
    /** the unit everything is under is shown with the rest */
    readonly whole?: boolean
    /** so many lines stand open to begin with: whole levels of them, as many as come to that */
    readonly atFirst?: number
  } = {},
) => {
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [sought, setSought] = useState('')
  const known = useMemo(() => new Map(units.map((unit) => [unit.id, unit])), [units])
  const lines = useMemo(() => unitLines(units, whole), [units, whole])
  const above = useMemo(() => new Set(lines.map(({ parentId }) => parentId)), [lines])
  const trail = useMemo(
    () => new Set([chosen ?? []].flat().flatMap((id) => lineageOf(known, id).map((up) => up.id))),
    [known, chosen],
  )
  /** how many levels are open until somebody turns one */
  const levels = useMemo(() => {
    if (atFirst === undefined) return lines.length <= ALL_OPEN ? Infinity : 0
    const deepest = Math.max(0, ...lines.map(({ depth }) => depth))
    let level = 1
    while (level < deepest && lines.filter(({ depth }) => depth <= level + 1).length <= atFirst)
      level += 1
    return level
  }, [lines, atFirst])
  const isOpen = (line: UnitLine) =>
    turned.get(line.id) ?? (line.depth < levels || trail.has(line.id))
  const shown: TreeLine[] = []
  let under: number | null = null
  for (const line of lines) {
    if (under !== null && line.depth > under) continue
    under = null
    const holds = above.has(line.id)
    const open = holds ? isOpen(line) : null
    if (open === false) under = line.depth
    shown.push({
      ...line,
      open,
      onTurn: () => setTurned(new Map(turned).set(line.id, open !== true)),
    })
  }
  const words = sought.trim().toLowerCase()
  const named = words === '' ? [] : lines.filter((line) => line.name.toLowerCase().includes(words))
  return {
    lines: shown,
    /** some of them stand under others */
    nested: lines.some(({ depth }) => depth > 0),
    all: lines,
    /** there are too many to stand open all at once */
    folds: lines.length > ALL_OPEN,
    sought,
    setSought,
    /** null while nothing is looked for */
    found:
      words === ''
        ? null
        : named.slice(0, FOUND).map((line): FoundUnit => ({
            ...line,
            above: lineageOf(known, line.id)
              .slice(0, -1)
              .slice(-2)
              .map(({ name }) => name)
              .join(' / '),
          })),
    /** how many more there are than are listed */
    more: Math.max(0, named.length - FOUND),
  }
}

export type UnitTree = ReturnType<typeof useUnitTree>
