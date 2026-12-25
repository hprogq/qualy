import type { PublicationUnit } from '../api.ts'
import { BOX, FULL, pieceOf } from '../paper/rings.ts'

// Everybody of a round as a ring of its units: a piece for each, as wide as
// it has people, those of one unit above them together with a gap to the next.

export interface UnitPiece {
  readonly unit: PublicationUnit
  readonly path: string
  /** the unit being read, or one inside it */
  readonly chosen: boolean
}

const MIDDLE = BOX / 2
const GAP = 0.02
const APART = 0.055

/** each unit with the ones above it, itself first */
const lineOf = (units: ReadonlyMap<string, PublicationUnit>, id: string): readonly string[] => {
  const line: string[] = []
  for (let at = units.get(id); at !== undefined; at = units.get(at.parentId ?? '')) {
    if (line.includes(at.id)) break
    line.push(at.id)
  }
  return line
}

export const unitRing = (
  units: readonly PublicationUnit[],
  level: string | null,
  chosen: string,
): readonly UnitPiece[] => {
  const known = new Map(units.map((unit) => [unit.id, unit]))
  const parts = units.filter((unit) => unit.level === level && unit.people > 0)
  if (parts.length < 2) return []
  const people = parts.reduce((sum, unit) => sum + unit.people, 0)
  const breaks = parts.filter(
    ({ parentId }, at) => parentId !== parts[(at + 1) % parts.length]!.parentId,
  ).length
  // where there are a great many the gaps would be all there is
  const small = Math.min(1, 40 / parts.length)
  const [gap, apart] = [GAP * small, breaks < 2 ? 0 : APART * small]
  const share = (FULL - parts.length * gap - breaks * apart) / people
  // whoever reads a unit smaller than a piece finds it in the piece it is in
  const about = new Set(chosen === '' ? [] : lineOf(known, chosen))
  const inside = parts.some(({ id }) => lineOf(known, id).includes(chosen))
  let turn = apart / 2
  return parts.map((unit, at) => {
    const from = turn
    const to = from + unit.people * share
    const next = parts[(at + 1) % parts.length]!
    turn = to + gap + (next.parentId === unit.parentId ? 0 : apart)
    const on =
      chosen !== '' && (inside ? lineOf(known, unit.id).includes(chosen) : about.has(unit.id))
    return {
      unit,
      path: pieceOf(MIDDLE, 80, 110, from, to, on ? 10 : 0),
      chosen: on,
    }
  })
}
