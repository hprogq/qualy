'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { orgApi } from './api.ts'
import { WHOLE } from './reads.ts'
import * as m from '#messages'

/** how many units there are and of how many kinds, beside the pages that hold them */
export default function FrontFigures({ context }: { context: NavigationBadgeContext }) {
  switch (context.navigationId) {
    case 'org/page/nav':
      return <Units />
    case 'org/types/nav':
      return <Kinds />
    default:
      return null
  }
}

function Units() {
  const { data } = useQuery(useApiQuery(orgApi).org.getTree.queryOptions(WHOLE))
  return data === undefined ? null : m.figure({ count: data.nodes.length })
}

function Kinds() {
  const { data } = useQuery(useApiQuery(orgApi).org.listTypes.queryOptions())
  return data === undefined ? null : m.figure({ count: data.types.length })
}
