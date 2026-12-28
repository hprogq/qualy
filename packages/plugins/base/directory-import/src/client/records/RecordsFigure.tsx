'use client'
import type { PeopleViewFigureContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { RECORDS_VIEW } from '../../views.ts'
import { directoryApi } from '../api.ts'
import { recordsRead } from './reads.ts'
import * as m from '#messages'

/** how often people were brought in, among the contents of the page of people */
export default function RecordsFigure({ context }: { context: PeopleViewFigureContext }) {
  return context.view === RECORDS_VIEW ? <Many /> : null
}

function Many() {
  const query = useApiQuery(directoryApi)
  const { data } = useQuery(query.directory.listUserImports.queryOptions(recordsRead(1)))
  return data === undefined ? null : m.records_many({ count: data.total })
}
