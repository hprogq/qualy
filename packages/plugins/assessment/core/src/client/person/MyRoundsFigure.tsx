'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ACCOUNT_ROUNDS } from '../../person-sides.ts'
import { assessmentApi } from '../api.ts'
import { LATEST, ownRoundsRead } from './reads.ts'

/** how many rounds the reader takes part in, beside the page that lists them */
export default function MyRoundsFigure({ context }: { context: NavigationBadgeContext }) {
  return context.navigationId === ACCOUNT_ROUNDS ? <Many /> : null
}

function Many() {
  const query = useApiQuery(assessmentApi)
  const read = useQuery(query.assessment.listMyBatches.queryOptions(ownRoundsRead(1, LATEST)))
  const many = read.data?.total ?? 0
  return many === 0 ? null : many
}
