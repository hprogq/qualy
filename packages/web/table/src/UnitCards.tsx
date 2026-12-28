import type { ReactNode } from 'react'
import { HandCard, HandRow } from '@qualy/ui/folio'
import { useList } from '@qualy/web-i18n'
import { Marked } from './Marked.tsx'
import { lineageOf, type TableUnit } from './unit-lines.ts'
import * as m from '#messages'

// The units as the contents of a page in the hand: two levels of them to a page. A
// unit that holds others stands over a card of those, and whatever holds none is on
// a card of its own at the end; one of them that goes on is the next page. So what
// is under what is said by the card it stands in, however deep an organization is,
// and every name begins at the same place.

export interface CardedUnit extends TableUnit {
  /** what kind of unit it is, for whoever counts what stands under another */
  readonly kind?: string | undefined
}

type Standing = Pick<CardedUnit, 'id' | 'name' | 'parentId'>

const childrenOf = (units: readonly CardedUnit[]) => {
  const under = new Map<string, CardedUnit[]>()
  for (const unit of units) {
    if (unit.parentId === null) continue
    const beside = under.get(unit.parentId)
    if (beside === undefined) under.set(unit.parentId, [unit])
    else beside.push(unit)
  }
  return under
}

/** where they begin: units that stand under none of the others */
const topsOf = <Unit extends Standing>(units: readonly Unit[]) => {
  const known = new Set(units.map(({ id }) => id))
  return units.filter(({ parentId }) => parentId === null || !known.has(parentId))
}

const lineTo = (units: readonly Standing[], id: string) =>
  lineageOf(new Map(units.map((unit) => [unit.id, unit])), id)

/**
 * The page of the contents that lists a unit: of whatever stands two levels over it,
 * or the first (null), which is of the one unit everything is under.
 */
export const cardedAt = (units: readonly Standing[], id: string): string | null => {
  const line = lineTo(units, id)
  return line.length > (topsOf(units).length === 1 ? 3 : 2) ? line.at(-3)!.id : null
}

/** what stands over a unit, in a few words; not the one everything is under */
export const aboveIn = (units: readonly Standing[], id: string): string =>
  lineTo(units, id)
    .slice(topsOf(units).length === 1 ? 1 : 0, -1)
    .slice(-2)
    .map(({ name }) => name)
    .join(' / ')

/** whether a unit leads on to others */
export const holdsUnits = (units: readonly Standing[], id: string): boolean =>
  units.some(({ parentId }) => parentId === id)

export function UnitCards({
  units,
  within = null,
  rooted = false,
  figureOf,
  quietOf,
  onPick,
}: {
  /** in the order they are read in, each after the one it stands under */
  units: readonly CardedUnit[]
  /** the unit whose page it is; none for the first */
  within?: string | null
  /** the one unit everything stands under is among them as well */
  rooted?: boolean
  figureOf?: ((unit: CardedUnit) => ReactNode) | undefined
  /** a unit with nothing to be found in it */
  quietOf?: ((unit: CardedUnit) => boolean) | undefined
  onPick: (unit: CardedUnit) => void
}) {
  const listed = useList()
  const under = childrenOf(units)
  const tops = topsOf(units)
  const top = within === null && tops.length === 1 ? tops[0]! : null
  const own =
    within !== null ? (under.get(within) ?? []) : top === null ? tops : (under.get(top.id) ?? [])
  const owners = own.filter(({ id }) => under.has(id))
  const others = own.filter(({ id }) => !under.has(id))
  /** what stands right under it, by its kinds, the most of them first */
  const saysOf = (unit: CardedUnit) => {
    const kinds = new Map<string, number>()
    for (const { kind = '' } of under.get(unit.id) ?? [])
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
    return listed(
      [...kinds]
        .sort(([, one], [, other]) => other - one)
        .map(([kind, count]) =>
          kind === '' ? m.unitsUnder({ count }) : m.unitsOfKind({ count, kind }),
        ),
    )
  }
  const row = (unit: CardedUnit) => (
    <HandRow
      key={unit.id}
      id={unit.id}
      strong
      quiet={quietOf?.(unit) === true}
      name={unit.name}
      says={saysOf(unit)}
      figure={figureOf?.(unit)}
      onPick={() => onPick(unit)}
    />
  )
  return (
    <>
      {rooted && top !== null && <HandCard label={top.name}>{row(top)}</HandCard>}
      {owners.map((owner) => (
        <HandCard
          key={owner.id}
          id={owner.id}
          name={owner.name}
          figure={figureOf?.(owner)}
          onPick={() => onPick(owner)}
        >
          {under.get(owner.id)!.map(row)}
        </HandCard>
      ))}
      {others.length > 0 && (
        <HandCard label={m.units()} name={owners.length > 0 ? m.otherUnits() : undefined}>
          {others.map(row)}
        </HandCard>
      )}
    </>
  )
}

/** the units a few words name, wherever they stand; nothing where they name none */
export function UnitMatches({
  units,
  sought,
  most,
  figureOf,
  onPick,
}: {
  units: readonly CardedUnit[]
  sought: string
  /** so many of them are listed */
  most: number
  figureOf?: ((unit: CardedUnit) => ReactNode) | undefined
  onPick: (unit: CardedUnit) => void
}) {
  const words = sought.trim().toLowerCase()
  const named = words === '' ? [] : units.filter(({ name }) => name.toLowerCase().includes(words))
  if (named.length === 0) return null
  return (
    <HandCard
      name={m.units()}
      {...(named.length > most ? { rest: m.unitsMore({ count: named.length - most }) } : {})}
    >
      {named.slice(0, most).map((unit) => (
        <HandRow
          key={unit.id}
          id={unit.id}
          strong
          name={<Marked text={unit.name} sought={sought.trim()} />}
          says={aboveIn(units, unit.id)}
          figure={figureOf?.(unit)}
          onPick={() => onPick(unit)}
        />
      ))}
    </HandCard>
  )
}
