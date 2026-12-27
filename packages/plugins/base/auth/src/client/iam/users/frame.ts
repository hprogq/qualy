import type { ApiResult } from '@qualy/web-runtime/api'
import type { PickedUnit } from '@qualy/web-table/unit-pick'
import type { TableUnit } from '@qualy/web-table/unit-lines'
import type { authApi } from '../../api.ts'

// What the page of people knows beside the people, put in the ways it is asked.

export type PeopleFrame = ApiResult<typeof authApi, 'identity', 'getPeopleFrame'>
export type PeoplePage = ApiResult<typeof authApi, 'identity', 'listPeople'>
export type PersonLine = PeoplePage['items'][number]
export type PersonDetail = ApiResult<typeof authApi, 'identity', 'getUser'>
export type UserType = PeopleFrame['userTypes'][number]

/** the units as the contents have them, each with how many of the list are there */
export const treeOf = (
  units: PeopleFrame['units'],
  counted: PeoplePage['units'],
): readonly TableUnit[] => {
  const own = new Map(counted.map(({ id, many }) => [id, many]))
  const under = new Map<string, number>()
  // from the last to the first, whatever is below a unit comes before it
  for (const { id, parentId } of units.toReversed()) {
    const within = (own.get(id) ?? 0) + (under.get(id) ?? 0)
    under.set(id, within)
    if (parentId !== null) under.set(parentId, (under.get(parentId) ?? 0) + within)
  }
  return units.map(({ id, name, parentId }) => ({
    id,
    name,
    parentId,
    many: own.get(id) ?? 0,
    within: under.get(id) ?? 0,
  }))
}

/** and as one of them is chosen, with what kind each is */
export const pickedUnits = ({ units, orgTypes }: PeopleFrame): readonly PickedUnit[] => {
  const kinds = new Map(orgTypes.map(({ id, name }) => [id, name]))
  return units.map(({ id, name, parentId, orgTypeId }) => ({
    id,
    name,
    parentId,
    many: 0,
    within: 0,
    kind: kinds.get(orgTypeId),
  }))
}

/** whether people of this kind may stand at a unit */
export const mayStand = (
  type: Pick<UserType, 'stands'> | undefined,
  unit: PeopleFrame['units'][number] | undefined,
): boolean =>
  type !== undefined &&
  unit !== undefined &&
  (type.stands === null || type.stands.includes(unit.orgTypeId))
