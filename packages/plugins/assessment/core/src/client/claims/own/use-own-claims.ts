import { useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { LiveChannelState } from '@qualy/web-runtime'
import { useApiQuery } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import type { BatchDto } from '../../phase/model.ts'
import type { EntryDto, FilingGateDto, ItemDto } from '../../entry/model.ts'
import { useMyEntriesQuery } from '../../entry/my-entries.ts'
import type { Standing } from '../../entry/standing.ts'
import { useBatchLive } from '../../live.ts'
import {
  type Claim,
  claimNameOf,
  claimStateOf,
  type CourseDto,
  type GroupDto,
  pathOf,
} from '../model.ts'

// Everything a participant's own claims in a round are read from, joined
// once: the questions and the groups they stand in, every claim they filed,
// what each counts for and how far its review has got.
//
// Three pages stand on it - the claims, the score and the front page - and
// each may show the same claim's drawer, so they read it the same way.

type TimelineStage = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getTimeline'
>['timeline'][number]

export interface OwnClaims {
  readonly batch: BatchDto
  readonly items: readonly ItemDto[]
  readonly groups: readonly GroupDto[]
  /** every claim of theirs, those given up included; newest last, as they were filed */
  readonly claims: readonly Claim[]
  readonly byId: ReadonlyMap<string, Claim>
  readonly standing: Standing | null
  /** when that was worked out */
  readonly scoredAt: number
  /** the phase gate's word on filing into each question */
  readonly gates: ReadonlyMap<string, FilingGateDto>
  readonly stages: readonly TimelineStage[]
  /** their own line on the roster, which a first claim names */
  readonly participantId: string | null
  /** nothing here moves any more: the round is archived, or they are off its roster */
  readonly closed: boolean
  readonly offRoster: boolean
  readonly pending: boolean
  /** why the page cannot be drawn at all, if it cannot */
  readonly failure: unknown
  /** the score alone could not be read, now or since it last was */
  readonly scoreless: unknown
  /** the questions or the claims were read, and could not be read again since */
  readonly behind: boolean
  readonly retrying: boolean
  readonly live: LiveChannelState
  /** read since the page opened, so that a claim missing from it is really gone */
  readonly fresh: boolean
  readonly retry: () => void
  readonly refresh: () => void
}

export function useOwnClaims(batch: BatchDto, enabled = true): OwnClaims {
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const batchId = batch.id
  const params = { batchId }

  // Wake-ups from the server, mapped to the exact reads they stale. Nothing
  // here touches a form somebody is filling in: it holds its own snapshot.
  const live = useBatchLive(batchId, ({ kinds, stale }) => {
    // a new stage may have opened or shut every act there is
    if (kinds.has('sync') || kinds.has('phase-changed')) {
      stale(query.assessment.key())
      return
    }
    const told = (...these: Parameters<typeof kinds.has>[0][]) =>
      these.some((kind) => kinds.has(kind))
    if (told('entries-changed', 'plan-changed'))
      stale(query.assessment.listMyEntries.key({ params, query: {} }))
    if (told('entries-changed', 'review-instance-changed'))
      stale(query.assessment.listMyCourses.key({ params }))
    if (told('entries-changed')) {
      stale(query.assessment.listMyActivity.key({ params, query: {} }))
      stale(query.assessment.getEntryHistory.key())
    }
    if (told('item-changed')) {
      stale(query.assessment.listItems.key({ params }))
      stale(query.assessment.listScoreGroups.key({ params }))
    }
    if (told('result-changed')) {
      stale(query.assessment.getMyResult.key({ params }))
      stale(query.assessment.listMyScoreMoves.key({ params, query: {} }))
    }
  })
  const slow = live.live ? 120_000 : 30_000
  const brisk = live.live ? 60_000 : 30_000

  const items = useQuery({
    ...query.assessment.listItems.queryOptions({ params }),
    refetchInterval: slow,
    enabled,
  })
  const groups = useQuery({
    ...query.assessment.listScoreGroups.queryOptions({ params }),
    refetchInterval: slow,
    enabled,
  })
  const result = useQuery({
    ...query.assessment.getMyResult.queryOptions({ params }),
    refetchInterval: brisk,
    enabled,
  })
  const mine = useQuery({
    ...useMyEntriesQuery(batchId),
    refetchInterval: brisk,
    enabled,
  })
  const courses = useQuery({
    ...query.assessment.listMyCourses.queryOptions({ params }),
    refetchInterval: slow,
    enabled,
  })
  const plan = useQuery({
    ...query.assessment.getTimeline.queryOptions({ params }),
    staleTime: 30_000,
    enabled,
  })

  const questions = useMemo(
    // a question still being composed is nobody's to see but its composers'
    () =>
      ((items.data?.items ?? []) as readonly ItemDto[]).filter((item) => item.status !== 'draft'),
    [items.data],
  )
  const structure = useMemo(() => (groups.data?.groups ?? []) as readonly GroupDto[], [groups.data])
  const entries = useMemo(() => (mine.data?.entries ?? []) as readonly EntryDto[], [mine.data])
  const standing = result.data ?? null

  const claims = useMemo((): readonly Claim[] => {
    const itemById = new Map(questions.map((item) => [item.id, item]))
    const paths = new Map(questions.map((item) => [item.id, pathOf(item, structure)]))
    const courseOf = new Map<string, CourseDto>(
      (courses.data?.courses ?? []).map((course) => [course.entryId, course]),
    )
    const unread = new Set(mine.data?.attention.unreadEntryIds ?? [])
    const worth = new Map(
      (standing?.lines ?? []).flatMap((line) =>
        line.kind === 'entry' && line.provenance?.entryId !== undefined
          ? [[line.provenance.entryId, line.value] as const]
          : [],
      ),
    )
    return entries.flatMap((entry): readonly Claim[] => {
      const item = itemById.get(entry.itemId)
      if (item === undefined) return []
      return [
        {
          id: entry.id,
          entry,
          item,
          path: paths.get(item.id) ?? [],
          state: claimStateOf(entry),
          name: claimNameOf(entry, item),
          course: courseOf.get(entry.id) ?? null,
          fresh: unread.has(entry.id),
          worth: worth.get(entry.id) ?? null,
        },
      ]
    })
  }, [questions, structure, entries, courses.data, mine.data, standing])

  const gates = useMemo(
    () =>
      new Map(
        ((mine.data?.filing ?? []) as readonly FilingGateDto[]).map((gate) => [gate.itemId, gate]),
      ),
    [mine.data],
  )
  // off the roster the server hides every question's way in, as it never does
  // for anybody still on it
  const offRoster =
    gates.size > 0 && [...gates.values()].every((gate) => gate.create.state === 'hidden')

  // what failed only in the background keeps what it last showed: taking the
  // page away would take an open form down with it
  const failed = (read: { error: unknown; data: unknown }) =>
    read.data === undefined && read.error !== null ? read.error : null
  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: query.assessment.key() })
  }, [queryClient, query])

  return {
    batch,
    items: questions,
    groups: structure,
    claims,
    byId: useMemo(() => new Map(claims.map((claim) => [claim.id, claim])), [claims]),
    standing,
    scoredAt: result.dataUpdatedAt,
    gates,
    stages: plan.data?.timeline ?? [],
    participantId: mine.data?.participantId ?? null,
    closed: batch.status === 'archived' || offRoster,
    offRoster,
    pending: items.isPending || groups.isPending || mine.isPending || result.isPending,
    failure: failed(items) ?? failed(groups) ?? failed(mine),
    scoreless: result.error,
    behind: [items, groups, mine].some((read) => read.isError && read.data !== undefined),
    retrying: items.isFetching || groups.isFetching || mine.isFetching || result.isFetching,
    live,
    fresh: mine.isFetchedAfterMount && items.data !== undefined,
    retry: () => {
      for (const read of [items, groups, mine, result, courses])
        if (read.isError) void read.refetch()
    },
    refresh,
  }
}
