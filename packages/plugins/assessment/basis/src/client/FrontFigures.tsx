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

/** what waits, as the page counts it; how many there are where nothing does */
function Figure({
  of: { all, pending },
  words,
}: {
  readonly of: {
    readonly all: number
    readonly pending: { readonly all: number; readonly due: number }
  }
  readonly words: (of: { readonly count: number }) => string
}) {
  return pending.due === 0 ? (
    commonMessages.figure_many({ count: all })
  ) : (
    <HandDue>{words({ count: pending.all })}</HandDue>
  )
}

function Charters() {
  const { data } = useQuery(useApiQuery(basisApi).assessmentBasis.charterOverview.queryOptions())
  return data === undefined ? null : <Figure of={data} words={m.pending_many} />
}

function Dictionaries() {
  const { data } = useQuery(useApiQuery(basisApi).assessmentBasis.dictionaryOverview.queryOptions())
  return data === undefined ? null : <Figure of={data} words={m.dictionaries_pendingMany} />
}
