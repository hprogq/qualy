'use client'
import { Condition } from '@qualy/plugin-assessment/client/round'
import { useWhen } from '@qualy/web-runtime/when'
import type { EndingAdviceContext } from '@qualy/plugin-assessment/surfaces'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { publicationApi } from './api.ts'
import { listRead, openingOf } from './reads.ts'

// Whether anybody was ever shown the results of a round about to be ended:
// worth a look first, and no reason to refuse.

export default function EndingAdvice({ context }: { context: EndingAdviceContext }) {
  const query = useApiQuery(publicationApi)
  const { moment } = useWhen()
  const list = useQuery({
    ...query.assessmentPublication.listPublications.queryOptions(listRead(context.batchId)),
    staleTime: 60_000,
  })
  // until it is known there is nothing to advise
  if (list.data === undefined) return null
  const last = openingOf(list.data.items, '')
  return (
    <Condition name={m.ending_shown()} state={last === undefined ? 'advised' : 'met'}>
      {last === undefined
        ? m.ending_never()
        : last.closesAt === null
          ? m.ending_open({ name: last.name })
          : last.state === 'open'
            ? m.ending_openUntil({ name: last.name, at: moment(Date.parse(last.closesAt)) })
            : m.ending_closed({ name: last.name, at: moment(Date.parse(last.closesAt)) })}
    </Condition>
  )
}
