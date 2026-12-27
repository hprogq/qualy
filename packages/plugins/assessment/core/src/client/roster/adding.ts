import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import {
  type Counted,
  type Counts,
  namedUnits,
  type Rule,
  type Selection,
} from '@qualy/web-table/choosing'

// Whom somebody is about to add to a roster: the people an organization has,
// each new to the roster, on it already, or once taken off.

export type SourcesDto = ApiResult<typeof assessmentApi, 'assessment', 'getRosterSources'>
export type SourceUnit = SourcesDto['units'][number]
export type Candidate = ApiResult<
  typeof assessmentApi,
  'assessment',
  'findCandidates'
>['free']['people'][number]

/** how many there are at a place, by how they stand to the roster */
export type Here = { readonly free: number; readonly gone: number; readonly inside: number }
export type RosterCounts = Counts<Here & Counted>

/** a unit that is taken takes whoever is new to the roster and of a kind asked for */
export const ruleOf = (types: ReadonlySet<string>): Rule<Candidate> => ({
  idOf: ({ userId }) => userId,
  goes: ({ stands, userTypeId }) => stands === 'free' && types.has(userTypeId),
})

/** how many stand at a unit, of the kinds asked for */
export const hereOf =
  (types: ReadonlySet<string>) =>
  ({ people }: Pick<SourceUnit, 'people'>): Here =>
    people
      .filter(({ userTypeId }) => types.has(userTypeId))
      .reduce<Here>(
        (sum, one) => ({
          free: sum.free + one.free,
          gone: sum.gone + one.gone,
          inside: sum.inside + one.inside,
        }),
        { free: 0, gone: 0, inside: 0 },
      )

/** what the server is asked to add */
export const additionOf = (
  units: readonly SourceUnit[],
  counts: Counts,
  selection: Selection<Candidate>,
  types: ReadonlySet<string>,
) => {
  const named = namedUnits(units, counts, selection)
  return {
    ...(named.length === 0
      ? {}
      : { units: named, userTypeIds: [...types], except: [...selection.except.keys()] }),
    userIds: [...selection.people.keys()],
  }
}

/** how many of them could hand in nothing from where they stand, or not everything */
export const shutOut = (
  units: readonly SourceUnit[],
  counts: Counts,
  selection: Selection<Candidate>,
  { goes }: Rule<Candidate>,
): { readonly all: number; readonly some: number } => {
  const alone = [...selection.people.values()].filter((person) => !goes(person))
  const many = (shut: SourceUnit['shut']) =>
    units
      .filter((unit) => unit.shut === shut)
      .reduce(
        (sum, { id }) =>
          sum + counts.own.get(id)!.taken + alone.filter((person) => person.unitId === id).length,
        0,
      )
  return { all: many('all'), some: many('some') }
}

/**
 * The unit the roster was drawn from, as far as it can be told: the lowest one
 * everybody on it is under. The first there is where nobody is on it yet.
 */
export const homeOf = (units: readonly SourceUnit[], { within }: RosterCounts): string | null => {
  const top = units[0]
  if (top === undefined) return null
  const all = Math.max(...units.map(({ id }) => within.get(id)!.inside))
  if (all === 0) return top.id
  return units.findLast(({ id }) => within.get(id)!.inside === all)?.id ?? top.id
}

/** the kinds of person asked for until somebody says: those on the roster, or the commonest there is */
export const usualTypes = (
  { units, types }: SourcesDto,
  onRoster: readonly { readonly id: string }[],
): readonly string[] => {
  const offered = types.filter(({ system }) => !system).map(({ id }) => id)
  const there = onRoster.map(({ id }) => id).filter((id) => offered.includes(id))
  if (there.length > 0) return there
  const many = new Map<string, number>()
  for (const { people } of units)
    for (const { userTypeId, free } of people)
      many.set(userTypeId, (many.get(userTypeId) ?? 0) + free)
  const [first] = offered.toSorted((a, b) => (many.get(b) ?? 0) - (many.get(a) ?? 0))
  return first === undefined ? [] : [first]
}
