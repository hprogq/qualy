import { useMemo, useState } from 'react'
import type { RowPicks } from '@qualy/web-table/data-table'
import { requestAt } from '@qualy/web-table/place'
import { usePicks } from '@qualy/web-table/use-picks'
import type { RosterPlace } from './reads.ts'
import type { PeopleDto, PersonDto } from './use-roster.ts'

// The people somebody takes together, one by one or everybody a list finds.
//
// Everybody is told to the server as what finds them, less the few that were
// let go of again: a list may be of more people than anything could name.

export interface Matching {
  readonly unitId?: string
  readonly search?: string
  readonly filter?: string
  readonly numbers?: readonly string[]
}
export type Whom =
  | { readonly participantIds: readonly string[] }
  | { readonly matching: Matching; readonly except?: readonly string[] }

/** what a list is narrowed to, as an act on everybody it finds says it */
export const matchingAt = ({
  table,
  numbers,
}: Pick<RosterPlace, 'table' | 'numbers'>): Matching => {
  const { page: _, limit: __, sort: ___, ...asked } = requestAt(table, 1)
  return { ...asked, ...(numbers.length === 0 ? {} : { numbers }) }
}

/** the people an act is about: how many, how the server is told, and those of them that are known */
export interface Chosen {
  readonly many: number
  readonly whom: Whom
  readonly known: readonly PersonDto[]
  /** everybody the list finds, less a few */
  readonly every: boolean
}

export const usePeoplePicks = (page: PeopleDto | undefined, place: RosterPlace) => {
  const rows = page?.items ?? []
  const total = page?.total ?? 0
  const matching = matchingAt(place)
  const scope = JSON.stringify(matching)
  const one = usePicks(rows, {
    keyOf: (row) => row.participantId,
    nameOf: (row) => row.name,
    scope,
  })
  const [taken, setTaken] = useState<{
    readonly scope: string
    readonly except: ReadonlyMap<string, PersonDto>
  } | null>(null)
  // of another list nothing is taken any more
  const every = taken !== null && taken.scope === scope ? taken : null
  const picks = useMemo((): RowPicks<PersonDto> => {
    if (every === null) return one.picks
    const has = (row: PersonDto) => !every.except.has(row.participantId)
    const here = rows.filter(has).length
    return {
      has,
      nameOf: one.picks.nameOf,
      toggle: (row) => {
        const except = new Map(every.except)
        if (!except.delete(row.participantId)) except.set(row.participantId, row)
        setTaken({ scope, except })
      },
      all: rows.length > 0 && here === rows.length,
      some: here > 0,
      toggleAll: () => setTaken(null),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [every, one.picks, page])
  const chosen: Chosen | null =
    every !== null
      ? {
          many: total - every.except.size,
          whom: {
            matching,
            ...(every.except.size === 0 ? {} : { except: [...every.except.keys()] }),
          },
          known: rows.filter((row) => !every.except.has(row.participantId)),
          every: true,
        }
      : one.picked.length === 0
        ? null
        : {
            many: one.picked.length,
            whom: { participantIds: one.picked.map((row) => row.participantId) },
            known: one.picked,
            every: false,
          }
  return {
    picks,
    chosen: chosen === null || chosen.many <= 0 ? null : chosen,
    drop: () => {
      one.drop()
      setTaken(null)
    },
    /** takes everybody the list finds; there once a whole page is taken and there is more than that */
    takeAll:
      every === null && one.picks.all && total > rows.length
        ? () => {
            one.drop()
            setTaken({ scope, except: new Map() })
          }
        : null,
    total,
  }
}

export type PeoplePicks = ReturnType<typeof usePeoplePicks>
