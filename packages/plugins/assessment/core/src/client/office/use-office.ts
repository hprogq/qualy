import { useMemo } from 'react'
import { type QueryKey, useQueryClient } from '@tanstack/react-query'
import { useApi, useApiQuery, usePageQueryState, useRunApi } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { stageWindowOf } from '../batch/stage-window.ts'
import { questionTreeOf } from '../contents/question-tree.ts'
import { opensTo } from '../entry/model.ts'
import { useBatchLive } from '../live.ts'
import type { BatchDto } from '../phase/model.ts'
import {
  countsRead,
  officeActsRead,
  officePlaceOf,
  recordsRead,
  revokedRead,
  unrecordedRead,
} from './reads.ts'

// Everything the page of what the office records stands on, kept current by
// the batch's wake-ups.

export type RecordsDto = ApiResult<typeof assessmentApi, 'assessment', 'listOfficeRecords'>
export type RecordDto = RecordsDto['items'][number]
export type UnrecordedDto = ApiResult<typeof assessmentApi, 'assessment', 'listUnrecorded'>
export type UnrecordedRow = UnrecordedDto['items'][number]
export type RevokedDto = ApiResult<typeof assessmentApi, 'assessment', 'listRevokedRecords'>
export type RevokedRow = RevokedDto['items'][number]
export type ActsDto = ApiResult<typeof assessmentApi, 'assessment', 'listOfficeActs'>
export type ActRow = ActsDto['items'][number]
export type ActDto = ApiResult<typeof assessmentApi, 'assessment', 'getOfficeAct'>

/** the wake-ups after which what is recorded, or how it stands, may have changed */
const MOVES = [
  'sync',
  'phase-changed',
  'entries-changed',
  'result-changed',
  'review-instance-changed',
  'item-changed',
  'roster-changed',
] as const

/** what has to be read again once something was recorded or taken back, here or by somebody else */
export const useOfficeStale = (batchId: string) => {
  const query = useApiQuery(assessmentApi)
  const params = { batchId }
  return (stale: (key: QueryKey) => void) => {
    stale(query.assessment.getOfficeContents.key({ params }))
    stale(query.assessment.countBesideRecords.key({ params, query: {} }))
    stale(query.assessment.listOfficeRecords.key({ params, query: {} }))
    stale(query.assessment.listRevokedRecords.key({ params, query: {} }))
    stale(query.assessment.listOfficeActs.key({ params, query: {} }))
    // whichever question, act or record is open
    stale([...query.assessment.listUnrecorded.key()])
    stale([...query.assessment.getOfficeAct.key()])
    stale([...query.assessment.getOfficeRecord.key()])
    stale([...query.assessment.getRecordTargets.key()])
    stale([...query.assessment.findRecordTargets.key()])
  }
}

/** where the page stands, by its address */
export const useOfficePlace = () => {
  const [view] = usePageQueryState('view')
  const [item] = usePageQueryState('item')
  const [tab] = usePageQueryState('tab')
  const [act] = usePageQueryState('act')
  const [did] = usePageQueryState('did')
  const [record] = usePageQueryState('record')
  const [q] = usePageQueryState('q')
  const [f] = usePageQueryState('f')
  const [sort] = usePageQueryState('sort')
  const [unit] = usePageQueryState('unit')
  const [page] = usePageQueryState('page')
  const [cols] = usePageQueryState('cols')
  return useMemo(() => {
    const said: Record<string, string> = {
      ...{ view, item, tab, act, did, record },
      ...{ q, f, sort, unit, page, cols },
    }
    return officePlaceOf((key) => said[key])
  }, [view, item, tab, act, did, record, q, f, sort, unit, page, cols])
}

/** the question a list was read for, as its key says */
const askedFor = (asked: { readonly queryKey: QueryKey } | undefined) => {
  const said = asked?.queryKey.at(-1) as
    | { params?: { itemId?: string }; query?: { itemId?: string } }
    | undefined
  return said?.params?.itemId ?? said?.query?.itemId ?? null
}

export function useOffice(batch: BatchDto) {
  const batchId = batch.id
  const place = useOfficePlace()
  const { view, itemId, tab } = place
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const queryClient = useQueryClient()
  const stale = useOfficeStale(batchId)
  const line = useBatchLive(batchId, ({ kinds, stale: gone }) => {
    if (MOVES.some((kind) => kinds.has(kind))) stale(gone)
  })
  // never without a poll: `live` proves the hop from here to the server, not
  // the one behind it
  const refetchInterval = line.live ? 60_000 : 30_000
  const params = { batchId }
  const timeline = useQuery({
    ...query.assessment.getTimeline.queryOptions({ params }),
    staleTime: 30_000,
  }).data?.timeline
  const contents = useQuery({
    ...query.assessment.getOfficeContents.queryOptions({ params }),
    refetchInterval,
  })
  const items = useQuery(query.assessment.listItems.queryOptions({ params }))
  const groups = useQuery(query.assessment.listScoreGroups.queryOptions({ params }))
  const counts = useQuery({
    ...query.assessment.countBesideRecords.queryOptions(countsRead(batchId, place)),
    enabled: view === 'records',
    refetchInterval,
    placeholderData: (before, asked) => (askedFor(asked) === itemId ? before : undefined),
  })
  const records = useQuery({
    ...query.assessment.listOfficeRecords.queryOptions(recordsRead(batchId, place)),
    // what stands over the sheet is counted from it whichever way it is read
    enabled: view === 'records',
    refetchInterval,
    // the rows of the choice before stay, as long as they have the same columns
    placeholderData: (before, asked) => (askedFor(asked) === itemId ? before : undefined),
  })
  const unrecorded = useQuery({
    ...query.assessment.listUnrecorded.queryOptions(unrecordedRead(batchId, itemId ?? '', place)),
    enabled: view === 'records' && tab === 'open' && itemId !== null,
    refetchInterval,
    placeholderData: (before, asked) => (askedFor(asked) === itemId ? before : undefined),
  })
  const revoked = useQuery({
    ...query.assessment.listRevokedRecords.queryOptions(revokedRead(batchId, place)),
    enabled: view === 'records' && tab === 'revoked',
    placeholderData: (before, asked) => (askedFor(asked) === itemId ? before : undefined),
  })
  const actsInput = officeActsRead(batchId, place)
  const acts = useInfiniteQuery({
    // the pages of a list are kept apart from a single page of it
    queryKey: [...query.assessment.listOfficeActs.key(actsInput), 'pages'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listOfficeActs({
          ...actsInput,
          query: { ...actsInput.query, ...(pageParam === null ? {} : { cursor: pageParam }) },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    enabled: view === 'acts',
    placeholderData: (before) => before,
  })
  const recorded = useMemo(
    () => new Map((contents.data?.items ?? []).map((one) => [one.itemId, one.recorded] as const)),
    [contents.data],
  )
  const tree = useMemo(
    () =>
      questionTreeOf(
        // what the office may record on is here whether or not it has; one
        // that was withdrawn is, for as long as it has records
        (items.data?.items ?? []).filter(
          (item) =>
            (item.status === 'active' && opensTo(item, 'administrative')) ||
            (item.status !== 'draft' && (item.id === itemId || (recorded.get(item.id) ?? 0) > 0)),
        ),
        groups.data?.groups ?? [],
      ),
    [items.data, groups.data, recorded, itemId],
  )
  const window = useMemo(
    () =>
      timeline === undefined
        ? undefined
        : stageWindowOf(timeline, (stage) => stage.recording === true),
    [timeline],
  )
  return {
    batch,
    place,
    line,
    /** when the office may record, as the round is planned; not known until the plan is read */
    window,
    /** it may now, and the round still takes changes */
    may:
      batch.capabilities.record &&
      batch.status !== 'archived' &&
      window !== undefined &&
      'stage' in window,
    items: items.data?.items ?? [],
    groups: groups.data?.groups ?? [],
    item: items.data?.items.find((one) => one.id === itemId),
    tree,
    contents,
    /** how many people have something recorded, question by question */
    recorded,
    counts,
    records,
    page: records.data,
    unrecorded,
    revoked,
    acts,
    refresh: () => stale((key) => void queryClient.invalidateQueries({ queryKey: key })),
  }
}

export type Office = ReturnType<typeof useOffice>
