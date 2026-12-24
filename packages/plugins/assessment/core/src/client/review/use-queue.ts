import { partialMatchKey } from '@tanstack/react-query'
import { useState } from 'react'
import { useApiQuery, usePageQueryState } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { useBatchLive } from '../live.ts'
import { queueRequestOf, validQueueFilters } from './inbox-reads.ts'
import { type QueuePage, useAwaitingQuery, useQueueRefresh, useReviewQueueQuery } from './queue.ts'

/** the batch went while its queue was being read */
export const BATCH_NOT_FOUND = 'ASSESSMENT_BATCH_NOT_FOUND'

type QueueSummary = Pick<
  QueuePage,
  | 'queueTotal'
  | 'queueFirstId'
  | 'filteredFirstId'
  | 'filteredTotal'
  | 'handledToday'
  | 'marks'
  | 'unitOptions'
>

/**
 * Everything waiting for this reader's decision in the round, and what their
 * step has asked somebody else for: paged by the server, kept current by the batch's
 * wake-ups, and read at all only by somebody who reviews here.
 */
export function useQueue(batchId: string, reviewing: boolean) {
  const [viewRaw] = usePageQueryState('view', 'item')
  const [item] = usePageQueryState('item')
  const [person] = usePageQueryState('person')
  const [day] = usePageQueryState('day')
  const [mark] = usePageQueryState('mark')
  const [unit] = usePageQueryState('unit')
  const [search] = usePageQueryState('q')
  const [page] = usePageQueryState('page')
  const [groupPage] = usePageQueryState('groupPage')
  const query = useApiQuery(assessmentApi)
  // queue changes arrive as wake-ups; the poll below is the fallback pace
  const refreshQueue = useQueueRefresh(batchId)
  const { live } = useBatchLive(batchId, ({ kinds, stale }) => {
    const moves = [
      'sync',
      'phase-changed',
      'review-inbox-changed',
      'review-instance-changed',
    ] as const
    if (!moves.some((kind) => kinds.has(kind))) return
    // the list and the rail's count, which is the desk's rather than this list's
    refreshQueue(stale)
    // a stage that began may have opened or closed reviewing
    if (kinds.has('phase-changed')) stale(query.assessment.getTimeline.key({ params: { batchId } }))
    stale(query.assessment.listAwaitingSupplements.key({ query: { batchId } }))
  })
  // The place in the address, read as the server reads it (inbox-reads.ts).
  const request = queueRequestOf({
    view: viewRaw,
    item,
    person,
    day,
    mark,
    unit,
    search,
    page,
    groupPage,
  })
  const invalid = !validQueueFilters(request)
  const groupingKey = query.assessment.listReviewInbox.key({
    query: { batchId, view: request.view, layout: request.layout },
  })
  const inbox = useQuery({
    ...useReviewQueueQuery(batchId, request),
    // Pages and filters can keep their old rows while reading. A different
    // grouping cannot interpret the old response's group keys or row order.
    placeholderData: (previous, previousQuery) =>
      previousQuery && partialMatchKey(previousQuery.queryKey, groupingKey) ? previous : undefined,
    enabled: reviewing && !invalid,
    refetchInterval: live ? 60_000 : 30_000,
  })
  // Keep the batch-wide controls steady while the new grouping is read.
  const filterKey = JSON.stringify([request.search ?? '', request.unitId ?? '', request.mark ?? ''])
  const [last, setLast] = useState<{ batchId: string; filterKey: string; summary: QueueSummary }>()
  if (
    inbox.data !== undefined &&
    !inbox.isPlaceholderData &&
    (last?.batchId !== batchId || last.filterKey !== filterKey || last.summary !== inbox.data)
  ) {
    setLast({ batchId, filterKey, summary: inbox.data })
  }
  const summary: QueueSummary | undefined =
    inbox.data ?? (last?.batchId === batchId ? last.summary : undefined)
  // what is out with somebody else, counted beside what can be decided now
  const asked = useQuery({
    ...useAwaitingQuery(batchId),
    enabled: reviewing,
    refetchInterval: live ? 60_000 : 30_000,
  })
  const selected =
    (request.view === 'person'
      ? request.person
      : request.view === 'time'
        ? request.day
        : request.itemId) ?? ''
  // A compatible placeholder still carries the index and filter options,
  // but its rows belong to the previous selection.
  const loadingSelection =
    inbox.isPlaceholderData && (inbox.data?.selected ?? '') !== selected ? selected : null
  const start =
    inbox.data !== undefined && !inbox.isPlaceholderData
      ? inbox.data
      : last?.batchId === batchId
        ? last.summary
        : undefined
  const startCurrent =
    (inbox.data !== undefined && !inbox.isPlaceholderData) ||
    (last?.batchId === batchId && last.filterKey === filterKey)
  return {
    inbox,
    request,
    invalid,
    summary: invalid ? undefined : summary,
    start: invalid ? undefined : start,
    startCurrent,
    scoped: selected !== '',
    loadingSelection,
    awaiting: asked.data?.total ?? 0,
  }
}

export type Queue = ReturnType<typeof useQueue>
