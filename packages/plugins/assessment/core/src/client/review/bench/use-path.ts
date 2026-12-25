import { useMemo } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import { pathOf } from '../../claims/model.ts'

/** the groups a question stands in and the question, as the bar over a claim says them */
export const usePathOf = (batchId: string, itemId: string | undefined): string => {
  const query = useApiQuery(assessmentApi)
  const params = { batchId }
  const items = useQuery(query.assessment.listItems.queryOptions({ params }))
  const groups = useQuery(query.assessment.listScoreGroups.queryOptions({ params }))
  return useMemo(() => {
    const item = items.data?.items.find((one) => one.id === itemId)
    return item === undefined
      ? ''
      : [...pathOf(item, groups.data?.groups ?? []), item.title].join(' / ')
  }, [items.data, groups.data, itemId])
}
