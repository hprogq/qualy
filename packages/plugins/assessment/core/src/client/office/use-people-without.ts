import { usePicks } from '../table/use-picks.ts'
import type { Office, UnrecordedRow } from './use-office.ts'

/** the people of a page who have none yet, and the ones of them somebody takes to be recorded on */
export const usePeopleWithout = (work: Office) => {
  const { unrecorded, place, may } = work
  const rows = unrecorded.data?.items ?? []
  const taking = usePicks(rows, {
    keyOf: (row) => row.participantId,
    nameOf: (row) => row.name,
    scope: [place.itemId, place.table.search, place.table.unitId].join('\n'),
  })
  const able = (row: UnrecordedRow) => may && row.refused === null
  return { ...taking, rows, able, chosen: taking.picked.filter(able) }
}

export type PeopleWithout = ReturnType<typeof usePeopleWithout>
