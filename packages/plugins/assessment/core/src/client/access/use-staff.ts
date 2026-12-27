import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiQuery, usePageQueryState, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { useNow } from '../batch/use-now.ts'
import type { BatchDto } from '../phase/model.ts'
import { unitLabels } from '@qualy/web-table/unit-lines'
import {
  actsRead,
  changesRead,
  contentsRead,
  dutiesRead,
  numberedRead,
  peopleRead,
  staffPlaceOf,
  type StaffPlace,
  temporaryRead,
} from './reads.ts'

// Everything the page of a round's staff stands on. Only the open list is
// read, beside the units and how much there is on each of the others.

/** where the page stands, by its address */
export const useStaffPlace = (): StaffPlace => {
  const [tab] = usePageQueryState('tab')
  const [unit] = usePageQueryState('unit')
  const [q] = usePageQueryState('q')
  const [page] = usePageQueryState('page')
  const [no] = usePageQueryState('no')
  const [state] = usePageQueryState('state')
  const [role] = usePageQueryState('role')
  const [can] = usePageQueryState('can')
  const [lasting] = usePageQueryState('lasting')
  const [made] = usePageQueryState('made')
  const [kind] = usePageQueryState('kind')
  const [person] = usePageQueryState('person')
  const [duty] = usePageQueryState('duty')
  const [act] = usePageQueryState('act')
  return useMemo(() => {
    const said: Record<string, string> = {
      ...{ tab, unit, q, page, no, state, role },
      ...{ can, lasting, made, kind, person, duty, act },
    }
    return staffPlaceOf((key) => said[key])
  }, [tab, unit, q, page, no, state, role, can, lasting, made, kind, person, duty, act])
}

/** every read that says something of a round's staff, for whoever changed it */
export const useStaffStale = () => {
  const { assessment } = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  return () => {
    for (const read of [
      assessment.getAccess,
      assessment.countAccess,
      assessment.listAccessPeople,
      assessment.findAccessPeople,
      assessment.getAccessPerson,
      assessment.listAccessChanges,
      assessment.listTemporaryAccess,
      assessment.listDuties,
      assessment.getDuty,
      assessment.listAccessActs,
      assessment.getAccessAct,
      assessment.appointmentOptions,
      // the overview says the same of the steps nobody is there for
      assessment.reviewAlerts,
    ]) {
      void queryClient.invalidateQueries({ queryKey: read.key() })
    }
  }
}

const AGAIN = 60_000

export function useStaff(batch: BatchDto) {
  const batchId = batch.id
  const place = useStaffPlace()
  const { tab } = place
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const now = useNow()
  const refresh = useStaffStale()
  const kept = <Data>(before: Data | undefined) => before

  const contents = useQuery({
    ...query.assessment.getAccess.queryOptions(contentsRead(batchId, place)),
    refetchInterval: AGAIN,
    placeholderData: kept,
  })
  const numbered = tab === 'people' && place.numbers.length > 0
  const listed = useQuery({
    ...query.assessment.listAccessPeople.queryOptions(peopleRead(batchId, place)),
    enabled: tab === 'people' && !numbered,
    refetchInterval: AGAIN,
    placeholderData: kept,
  })
  const found = useQuery({
    ...query.assessment.findAccessPeople.queryOptions(numberedRead(batchId, place)),
    enabled: numbered,
    placeholderData: kept,
  })
  const people = numbered ? found : listed
  const changes = useQuery({
    ...query.assessment.listAccessChanges.queryOptions(changesRead(batchId, place)),
    enabled: tab === 'changes',
    refetchInterval: AGAIN,
    placeholderData: kept,
  })
  const temporary = useQuery({
    ...query.assessment.listTemporaryAccess.queryOptions(temporaryRead(batchId, place)),
    enabled: tab === 'temporary',
    refetchInterval: AGAIN,
    placeholderData: kept,
  })
  const duties = useQuery({
    ...query.assessment.listDuties.queryOptions(dutiesRead(batchId, place)),
    enabled: tab === 'duties',
    refetchInterval: AGAIN,
    placeholderData: kept,
  })
  const asked = actsRead(batchId, place)
  const acts = useInfiniteQuery({
    // the pages of a list are kept apart from a single page of it
    queryKey: [...query.assessment.listAccessActs.key(asked), 'pages'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listAccessActs({
          ...asked,
          query: { ...asked.query, ...(pageParam === null ? {} : { cursor: pageParam }) },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    enabled: tab === 'acts',
    placeholderData: kept,
  })
  const units = contents.data?.units
  const labels = useMemo(() => unitLabels(units ?? []), [units])

  return {
    batch,
    place,
    now,
    /** a closed round only takes back what it gave, and turns things off */
    over: batch.status === 'archived',
    contents,
    /** what a unit is called where it stands by itself */
    labels,
    people,
    /** the numbers of a pasted list nobody here has */
    missing: numbered ? (found.data?.missing ?? []) : [],
    changes,
    temporary,
    duties,
    acts,
    refresh,
  }
}
export type Staff = ReturnType<typeof useStaff>
