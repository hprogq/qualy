import { useMemo } from 'react'
import { type QueryKey, useQueryClient } from '@tanstack/react-query'
import { useApi, useApiQuery, usePageQueryState, useRunApi } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import { useNow } from '../../batch/use-now.ts'
import { useBatchZone } from '../../batch/zone.ts'
import { questionTreeOf } from '../../contents/question-tree.ts'
import { useBatchLive } from '../../live.ts'
import type { BatchDto } from '../../phase/model.ts'
import { dayBegan } from '../../batch/calendar.ts'
import { actsRead, askedRead, deskPlaceOf, queueRead } from './reads.ts'
import { DAYS_BACK } from './spans.ts'

// Everything the page of a reviewer's work stands on, kept current by the
// batch's wake-ups.

export type DeskDto = ApiResult<typeof assessmentApi, 'assessment', 'getReviewDesk'>
export type QueueDto = ApiResult<typeof assessmentApi, 'assessment', 'listReviewQueue'>
export type WaitingDto = QueueDto['items'][number]
export type AskedDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listAwaitingSupplements'
>['items'][number]
export type ActsDto = ApiResult<typeof assessmentApi, 'assessment', 'listReviewActs'>
export type ActDto = ActsDto['items'][number]

/** what has to be read again once a claim was dealt with, here or by somebody else */
export const useDeskRefresh = (batchId: string): ((stale: (key: QueryKey) => void) => void) => {
  const query = useApiQuery(assessmentApi)
  const params = { batchId }
  return (stale) => {
    stale(query.assessment.getReviewDesk.key({ params }))
    stale(query.assessment.listReviewQueue.key({ params, query: {} }))
    stale(query.assessment.listAwaitingSupplements.key({ params, query: {} }))
    stale(query.assessment.listReviewActs.key({ params, query: {} }))
    // the rail's count is the reader's desk, which the overview reads as well
    stale(query.assessment.getMyOverview.key({ params }))
  }
}

/** the wake-ups after which what waits may have changed */
const MOVES = ['sync', 'phase-changed', 'review-inbox-changed', 'review-instance-changed'] as const

/** where the page stands, by its address */
export const useDeskPlace = () => {
  const [view] = usePageQueryState('view')
  const [item] = usePageQueryState('item')
  const [act] = usePageQueryState('act')
  const [about] = usePageQueryState('about')
  const [when] = usePageQueryState('when')
  const [q] = usePageQueryState('q')
  const [f] = usePageQueryState('f')
  const [sort] = usePageQueryState('sort')
  const [unit] = usePageQueryState('unit')
  const [page] = usePageQueryState('page')
  const [cols] = usePageQueryState('cols')
  return useMemo(() => {
    const said: Record<string, string> = {
      ...{ view, item, act, about, when },
      ...{ q, f, sort, unit, page, cols },
    }
    const read = (key: string) => said[key]
    return { place: deskPlaceOf(read), read }
  }, [view, item, act, about, when, q, f, sort, unit, page, cols])
}

export function useReviewDesk(batch: BatchDto) {
  const batchId = batch.id
  const { place, read } = useDeskPlace()
  const query = useApiQuery(assessmentApi)
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const queryClient = useQueryClient()
  const zone = useBatchZone()
  const now = useNow()
  const refresh = useDeskRefresh(batchId)
  const line = useBatchLive(batchId, ({ kinds, stale }) => {
    if (!MOVES.some((kind) => kinds.has(kind))) return
    refresh(stale)
  })
  // never without a poll: `live` proves the hop from here to the server, not
  // the one behind it, and a wake-up lost between them must decay into a late
  // look rather than a page that stands still
  const refetchInterval = line.live ? 60_000 : 30_000
  const params = { batchId }
  const desk = useQuery({
    ...query.assessment.getReviewDesk.queryOptions({ params }),
    refetchInterval,
  })
  const items = useQuery(query.assessment.listItems.queryOptions({ params }))
  const groups = useQuery(query.assessment.listScoreGroups.queryOptions({ params }))
  const queue = useQuery({
    ...query.assessment.listReviewQueue.queryOptions(queueRead(batchId, place)),
    enabled: place.view === 'waiting',
    refetchInterval,
    // the rows of the choice before stay until those of this one are here, as
    // long as they are claims on the same question: their columns are its own
    placeholderData: (before, asked) =>
      (asked?.queryKey.at(-1) as { query?: { itemId?: string } } | undefined)?.query?.itemId ===
      (place.itemId ?? undefined)
        ? before
        : undefined,
  })
  const asked = useQuery({
    ...query.assessment.listAwaitingSupplements.queryOptions(askedRead(batchId, place)),
    enabled: place.view === 'asked',
    refetchInterval,
    placeholderData: (before) => before,
  })
  const span = place.acts.span
  const since = span === null ? null : dayBegan(now, zone, DAYS_BACK[span])
  const done = actsRead(batchId, place, since)
  const acts = useInfiniteQuery({
    // the pages of a list are kept apart from a single page of it
    queryKey: [...query.assessment.listReviewActs.key(done), 'pages'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listReviewActs({
          ...done,
          query: { ...done.query, ...(pageParam === null ? {} : { cursor: pageParam }) },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    enabled: place.view === 'done',
    refetchInterval,
  })
  const tree = useMemo(() => {
    const known = new Set((desk.data?.items ?? []).map((one) => one.itemId))
    if (place.itemId !== null) known.add(place.itemId)
    return questionTreeOf(
      (items.data?.items ?? []).filter((item) => known.has(item.id)),
      groups.data?.groups ?? [],
    )
  }, [desk.data, items.data, groups.data, place.itemId])
  const waiting = useMemo(
    () => new Map((desk.data?.items ?? []).map((one) => [one.itemId, one.waiting] as const)),
    [desk.data],
  )
  return {
    batch,
    place,
    /** the address as it stands, for the run that begins here */
    read,
    line,
    desk,
    items: items.data?.items ?? [],
    groups: groups.data?.groups ?? [],
    tree,
    waiting,
    queue,
    asked,
    acts,
    refresh: () => refresh((key) => void queryClient.invalidateQueries({ queryKey: key })),
  }
}

export type ReviewDesk = ReturnType<typeof useReviewDesk>
