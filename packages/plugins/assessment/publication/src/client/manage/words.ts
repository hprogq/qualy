import { useList } from '@qualy/web-i18n'
import type { PublicationAudience, PublicationLevel } from '../api.ts'
import * as m from '#messages'

// How what was decided about a publication is said in few words: over the
// settings, before it is confirmed, and in the record of what was done.

/** the four ways of publishing: whether others are listed, and whether places are told */
export const wayOf = ({ others, ranks }: Pick<PublicationAudience, 'others' | 'ranks'>): string =>
  others === 'none'
    ? ranks.length === 0
      ? m.way_own()
      : m.way_ownRanks()
    : ranks.length === 0
      ? m.way_list()
      : m.way_listRanks()

type Levels = readonly Pick<PublicationLevel, 'id' | 'name' | 'units'>[]

export const levelName = (levels: Levels, id: string): string => {
  const level = levels.find((one) => one.id === id)
  return level?.name ?? m.level_all()
}

/** past this many kinds the first two are named and the rest counted */
const NAMED = 3

/** the kinds of unit places are told in */
export function useRanksWord(): (
  audience: Pick<PublicationAudience, 'ranks'>,
  levels: Levels,
) => string {
  const listed = useList()
  return ({ ranks }, levels) => {
    // the narrowest first, whatever order they were ticked in
    const names = levels
      .filter(({ id }) => ranks.includes(id))
      .map(({ id }) => levelName(levels, id))
    return names.length === 0
      ? m.ranks_none()
      : names.length > NAMED
        ? m.ranks_many({ first: listed(names.slice(0, 2)), count: names.length })
        : listed(names)
  }
}

/** who may see the others: everybody, or those of one's own unit */
export const withinWord = ({ within }: Pick<PublicationAudience, 'within'>, levels: Levels) =>
  within === null ? m.level_all() : m.within_unit({ unit: levelName(levels, within) })
