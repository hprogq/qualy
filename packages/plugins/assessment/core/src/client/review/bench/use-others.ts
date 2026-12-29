import { useMemo, useState } from 'react'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import type { OtherOrder, OtherPlace } from '../../../review/other-states.ts'
import { assessmentApi } from '../../api.ts'
import type { OtherClaimDto } from '../dto.ts'
import { firstOthers, othersRead } from './others-read.ts'

// The other claims of the person whose claim is on the desk. The first of
// them, closest first, are read with the claim: whether one came with the
// same file is said beside that file, whoever looks at the list or not.

const NOWHERE: Readonly<Record<OtherPlace, number>> = { item: 0, round: 0, elsewhere: 0 }

export const useOthers = (instanceId: string, enabled: boolean) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const [search, setSearch] = useState('')
  const [order, setOrder] = useState<OtherOrder>('near')
  /** where those stand that are listed; null for all of them */
  const [place, setPlace] = useState<OtherPlace | null>(null)
  const first = useQuery({
    ...query.assessment.listOtherClaims.queryOptions(firstOthers(instanceId)),
    enabled,
  })
  const asked = othersRead(instanceId, search, order, place)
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
    ...(first.data === undefined || search.trim() !== '' || order !== 'near' || place !== null
      ? {}
      : { initialData: { pages: [first.data], pageParams: [1] } }),
    placeholderData: (before) => before,
  })
  const pairs = first.data?.shared
  /** which of the others came with a file of this claim, by that file */
  const sharing = useMemo(() => {
    const by = new Map<string, string[]>()
    for (const { attachmentId, entryId } of pairs ?? [])
      by.set(attachmentId, [...(by.get(attachmentId) ?? []), entryId])
    return by
  }, [pairs])
  const items = list.data?.pages.flatMap((page) => page.items) ?? []
  return {
    /** how many there are, whatever is searched for */
    all: first.data?.all ?? 0,
    /** and how many of them stand where */
    many: first.data?.many ?? NOWHERE,
    place,
    setPlace,
    sharing,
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
