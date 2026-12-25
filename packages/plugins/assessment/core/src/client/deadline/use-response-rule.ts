import { useMemo } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import type { ResponseRule } from '../../review/terms.ts'
import { assessmentApi } from '../api.ts'
import { responseRuleOf } from './rule.ts'

/**
 * How this round gives somebody time to answer now: null where it sets no
 * deadlines, and undefined until the round has been read. The page around a
 * claim has read it already, so this costs nobody a request.
 */
export const useResponseRule = (batchId: string): ResponseRule | null | undefined => {
  const query = useApiQuery(assessmentApi)
  const batch = useQuery(query.assessment.getBatch.queryOptions({ params: { batchId } })).data
    ?.batch
  return useMemo(() => (batch === undefined ? undefined : responseRuleOf(batch)), [batch])
}
