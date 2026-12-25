import { useEffect, useMemo, useRef } from 'react'
import { type QueryKey, useQueryClient } from '@tanstack/react-query'
import { useApi, useApiQuery, usePageQueryState, useRunApi } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { useNow } from '../batch/use-now.ts'
import { useBatchLive } from '../live.ts'
import type { BatchDto } from '../phase/model.ts'
import { unitLabels } from '../table/unit-lines.ts'
import { ROSTER_MAX_WAIT, ROSTER_SETTLE, settler } from './live-settle.ts'
import {
  besideRead,
  changesRead,
  movedRead,
  peopleRead,
  removedRead,
  type RosterPlace,
  rosterPlaceOf,
} from './reads.ts'

// Everything the page of a round's people stands on, kept current by the
// batch's wake-ups.

export type PeopleDto = ApiResult<typeof assessmentApi, 'assessment', 'listRoster'>
export type PersonDto = PeopleDto['items'][number]
export type MovedDto = ApiResult<typeof assessmentApi, 'assessment', 'listParticipantPlacements'>
export type MovedRow = MovedDto['items'][number]
export type RemovedDto = ApiResult<typeof assessmentApi, 'assessment', 'listRemovedParticipants'>
export type RemovedRow = RemovedDto['items'][number]
export type ChangesDto = ApiResult<typeof assessmentApi, 'assessment', 'listRosterChanges'>
export type ChangeRow = ChangesDto['items'][number]
export type MemberDto = ApiResult<typeof assessmentApi, 'assessment', 'getParticipant'>

/** the wake-ups after which somebody's claims, or what they come to, may have moved */
const MOVES = [
  'sync',
  'phase-changed',
  'entries-changed',
  'result-changed',
  'review-inbox-changed',
  'review-instance-changed',
  'item-changed',
  'roster-changed',
] as const

/** while everybody is being scored, how soon it is worth looking again */
const SCORING_AGAIN = 1_500

/** where the page stands, by its address */
export const useRosterPlace = (): RosterPlace => {
  const [tab] = usePageQueryState('tab')
  const [no] = usePageQueryState('no')
  const [kind] = usePageQueryState('kind')
  const [participant] = usePageQueryState('participant')
  const [claim] = usePageQueryState('claim')
  const [q] = usePageQueryState('q')
  const [f] = usePageQueryState('f')
  const [sort] = usePageQueryState('sort')
  const [unit] = usePageQueryState('unit')
  const [page] = usePageQueryState('page')
  const [cols] = usePageQueryState('cols')
  return useMemo(() => {
    const said: Record<string, string> = {
      ...{ tab, no, kind, participant, claim },
      ...{ q, f, sort, unit, page, cols },
    }
    return rosterPlaceOf((key) => said[key])
  }, [tab, no, kind, participant, claim, q, f, sort, unit, page, cols])
}

/** every read that says something of the people of this round, for whoever changed it */
export const useRosterStale = (batchId: string) => {
  const query = useApiQuery(assessmentApi)
  const params = { batchId }
  return (stale: (key: QueryKey) => void) => {
    stale(query.assessment.getRoster.key({ params }))
    stale(query.assessment.listRoster.key({ params, query: {} }))
    stale(query.assessment.countBesideRoster.key({ params, query: {} }))
    stale(query.assessment.listParticipantPlacements.key({ params, query: {} }))
    stale(query.assessment.listRemovedParticipants.key({ params, query: {} }))
    stale(query.assessment.listRosterChanges.key({ params, query: {} }))
    stale(query.assessment.getRosterSources.key({ params }))
    // whoever is open, and what they filed
    stale([...query.assessment.getParticipant.key()])
    stale([...query.assessment.getParticipantResult.key()])
    stale(query.assessment.listClaims.key({ params, query: {} }))
  }
}

export function useRoster(batch: BatchDto) {
  const batchId = batch.id
  const place = useRosterPlace()
  const { tab } = place
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const queryClient = useQueryClient()
  const now = useNow()
  const stale = useRosterStale(batchId)
  const refresh = () => stale((key) => void queryClient.invalidateQueries({ queryKey: key }))
  // everybody's claims move all day long while a round is reviewed, and the
  // list is of everybody: it is read again once a burst of wake-ups is over
  const again = useRef(refresh)
  again.current = refresh
  const stirred = useMemo(
    () =>
      settler<null>({
        settle: ROSTER_SETTLE,
        maxWait: ROSTER_MAX_WAIT,
        fire: () => again.current(),
      }),
    [],
  )
  useEffect(() => () => stirred.cancel(), [stirred])
  const line = useBatchLive(batchId, ({ kinds }) => {
    if (MOVES.some((kind) => kinds.has(kind))) stirred.wake(null)
  })
  // never without a poll: `live` proves the hop from here to the server, not
  // the one behind it
  const refetchInterval = line.live ? 60_000 : 30_000
  const { capabilities, status } = batch
  const runs = capabilities.manage
  const contents = useQuery({
    ...query.assessment.getRoster.queryOptions({ params: { batchId } }),
    refetchInterval,
  })
  const people = useQuery({
    ...query.assessment.listRoster.queryOptions(peopleRead(batchId, place)),
    enabled: tab !== 'changes',
    refetchInterval: ({ state }) =>
      state.data?.scoring === true ? SCORING_AGAIN : refetchInterval,
    placeholderData: (before) => before,
  })
  const beside = useQuery({
    ...query.assessment.countBesideRoster.queryOptions(besideRead(batchId, place)),
    refetchInterval,
    placeholderData: (before) => before,
  })
  const moved = useQuery({
    ...query.assessment.listParticipantPlacements.queryOptions(movedRead(batchId, place)),
    enabled: runs && tab === 'moved',
    placeholderData: (before) => before,
  })
  const removed = useQuery({
    ...query.assessment.listRemovedParticipants.queryOptions(removedRead(batchId, place)),
    enabled: tab === 'removed',
    placeholderData: (before) => before,
  })
  const changesInput = changesRead(batchId, place)
  const changes = useInfiniteQuery({
    // the pages of a list are kept apart from a single page of it
    queryKey: [...query.assessment.listRosterChanges.key(changesInput), 'pages'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listRosterChanges({
          ...changesInput,
          query: {
            ...changesInput.query,
            ...(pageParam === null ? {} : { cursor: pageParam }),
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    enabled: tab === 'changes',
    placeholderData: (before) => before,
  })
  const units = contents.data?.units
  const labels = useMemo(() => unitLabels(units ?? []), [units])
  return {
    batch,
    place,
    line,
    now,
    /** adding people, taking them off and what the organization changed are for whoever runs the round */
    runs,
    /** and only while the round still takes changes */
    may: runs && status !== 'archived',
    /** there are claims and points to speak of */
    begun: contents.data?.begun === true,
    contents,
    /** what a unit is called where it stands by itself */
    labels,
    people,
    beside,
    moved,
    removed,
    changes,
    refresh,
  }
}

export type Roster = ReturnType<typeof useRoster>

/** whether the reader reads claims at all, and not only the accounts beside them */
export const canSee = ({ batch }: Pick<Roster, 'batch'>): boolean => {
  const { manage, readAll, redetermine } = batch.capabilities
  return manage || readAll || redetermine
}
