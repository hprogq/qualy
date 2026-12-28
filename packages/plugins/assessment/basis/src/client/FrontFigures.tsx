'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { HandDue } from '@qualy/ui/folio'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from './api.ts'
import * as m from '#messages'

/** what waits for the reader among the charters and the dictionaries, or how many there are of each */
export default function FrontFigures({ context }: { context: NavigationBadgeContext }) {
  switch (context.navigationId) {
    case 'assessment-basis/charters/nav':
      return <Charters />
    case 'assessment-basis/dictionaries/nav':
      return <Dictionaries />
    default:
      return null
  }
}

/** the first thing there is to do, in the words of the page it is done on; how many there are without one */
function Figure({
  waits,
  all,
}: {
  readonly waits: readonly (readonly [number, (of: { readonly count: number }) => string])[]
  readonly all: number
}) {
  const [count, words] = waits.find(([many]) => many > 0) ?? []
  return count === undefined || words === undefined ? (
    commonMessages.figure_many({ count: all })
  ) : (
    <HandDue>{words({ count })}</HandDue>
  )
}

function Charters() {
  const { data } = useQuery(useApiQuery(basisApi).assessmentBasis.charterOverview.queryOptions())
  if (data === undefined) return null
  const { attention, proofreading, ready } = data.inHand
  return (
    <Figure
      all={data.all}
      waits={[
        [attention, m.imports_dueMany],
        [proofreading, m.imports_proofMany],
        [ready, m.imports_readyMany],
      ]}
    />
  )
}

function Dictionaries() {
  const { data } = useQuery(useApiQuery(basisApi).assessmentBasis.dictionaryOverview.queryOptions())
  if (data === undefined) return null
  const { repeated, unpublished } = data.waiting
  return (
    <Figure
      all={data.all}
      waits={[
        [repeated, m.dictionaries_repeatedMany],
        [unpublished, m.dictionaries_unpublishedMany],
      ]}
    />
  )
}
