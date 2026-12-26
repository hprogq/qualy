import { useMemo, useState } from 'react'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import type { OtherOrder } from '../../../review/other-states.ts'
import { assessmentApi } from '../../api.ts'
import type { OtherClaimDto } from '../dto.ts'
import { firstOthers, othersRead } from './others-read.ts'

// The other claims of the person whose claim is on the desk. The first of
// them, closest first, are read with the claim: whether one came with the
// same file is said beside that file, whoever looks at the list or not.

export const useOthers = (instanceId: string, enabled: boolean) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const [search, setSearch] = useState('')
  const [order, setOrder] = useState<OtherOrder>('near')
  /** the round they are narrowed to; null for all of them */
  const [batchId, setBatchId] = useState<string | null>(null)
  const first = useQuery({
    ...query.assessment.listOtherClaims.queryOptions(firstOthers(instanceId)),
    enabled,
  })
  const asked = othersRead(instanceId, search, order, batchId)
  const list = useInfiniteQuery({
    queryKey: [...query.assessment.listOtherClaims.key(asked), 'pages'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listOtherClaims({
          ...asked,
          query: { ...asked.query, page: String(pageParam) },
        }),
      ),
    getNextPageParam: (last) =>
      last.page * last.pageSize < last.total ? last.page + 1 : undefined,
    enabled,
    // what was read with the claim is the first page of the list it opens on
    ...(first.data === undefined || search.trim() !== '' || order !== 'near' || batchId !== null
      ? {}
      : { initialData: { pages: [first.data], pageParams: [1] } }),
    placeholderData: (before) => before,
  })
  const shared = useMemo(
    () => new Map((first.data?.shared ?? []).map((one) => [one.attachmentId, one.entryId])),
    [first.data],
  )
  const items = list.data?.pages.flatMap((page) => page.items) ?? []
  return {
    /** how many there are, whatever is searched for */
    all: first.data?.all ?? 0,
    /** the rounds they come from, with how many in each */
    batches: first.data?.batches ?? [],
    batchId,
    setBatchId,
    /** the files of the claim that came with another one, and with which */
    shared,
    list,
    items,
    /** one of those read so far, whether the list shows it now or not */
    find: (entryId: string): OtherClaimDto | undefined =>
      [...items, ...(first.data?.items ?? [])].find((one) => one.entryId === entryId),
    search,
    setSearch,
    order,
    setOrder,
  }
}

export type Others = ReturnType<typeof useOthers>
