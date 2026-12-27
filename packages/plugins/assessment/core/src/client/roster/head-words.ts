import { useWhen } from '@qualy/web-runtime/when'
import type { RosterTab } from './reads.ts'
import type { Roster } from './use-roster.ts'
import * as m from '#messages'

// What stands over the list of people: the ways it can be read, and as of
// when what it says holds.

/** the ways the people can be read, with how many wait on each beside the list itself */
export const tabsOf = (
  { runs, beside }: Pick<Roster, 'runs' | 'beside'>,
  hand = false,
): readonly { value: RosterTab; name: string; count?: number; due?: boolean }[] => [
  { value: 'people', name: m.people_list() },
  ...(runs
    ? [
        {
          value: 'moved' as const,
          name: m.people_moved(),
          count: beside.data?.moved ?? 0,
          due: true,
        },
      ]
    : []),
  { value: 'removed', name: m.people_removed(), count: beside.data?.removed ?? 0 },
  // at a desk the record is a line of the contents, which a phone has no room beside it for
  ...(hand ? [{ value: 'changes' as const, name: m.people_changes() }] : []),
]

/** as of when everybody's points hold, or that newer ones are on their way */
export const useAsOf = ({
  begun,
  people,
}: Pick<Roster, 'begun' | 'people'>): string | undefined => {
  const when = useWhen()
  const page = people.data
  if (!begun || page === undefined) return undefined
  if (page.scoredAt === null) return page.scoring ? m.people_scoring() : m.people_unscored()
  return page.scoring
    ? m.people_rescoring({ at: when.moment(Date.parse(page.scoredAt)) })
    : m.people_asOf({ at: when.moment(Date.parse(page.scoredAt)) })
}
