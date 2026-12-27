import { useApi, useRunApi } from '@qualy/web-runtime'
import { usePicks } from '@qualy/web-table/use-picks'
import { assessmentApi } from '../api.ts'
import { unrecordedRead } from './reads.ts'
import type { Office, UnrecordedRow } from './use-office.ts'

/** the people of a page who have none yet, and the ones of them somebody takes to be recorded on */
export const usePeopleWithout = (work: Office) => {
  const { unrecorded, place, may } = work
  const rows = unrecorded.data?.items ?? []
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const asked = unrecordedRead(work.batch.id, place.itemId ?? '', place)
  const taking = usePicks(rows, {
    list: {
      total: unrecorded.data?.total ?? 0,
      read: (at) =>
        run(api.assessment.listUnrecorded({ ...asked, query: { ...asked.query, ...at } })),
    },
    keyOf: (row) => row.participantId,
    nameOf: (row) => row.name,
    scope: [place.itemId, place.table.search, place.table.unitId].join('\n'),
  })
  const able = (row: UnrecordedRow) => may && row.refused === null
  return { ...taking, rows, able, chosen: taking.picked.filter(able) }
}

export type PeopleWithout = ReturnType<typeof usePeopleWithout>
