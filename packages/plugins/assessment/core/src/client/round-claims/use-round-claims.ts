import { useMemo } from 'react'
import { type QueryKey, useQueryClient } from '@tanstack/react-query'
import { useApiQuery, usePageQueryState } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { dayBegan } from '@qualy/ui/instant'
import { useNow } from '../batch/use-now.ts'
import { useClockZone } from '@qualy/web-runtime/when'
import { questionTreeOf } from '../contents/question-tree.ts'
import { opensTo } from '../entry/model.ts'
import { useBatchLive } from '../live.ts'
import type { BatchDto } from '../phase/model.ts'
import {
  CLAIM_TABS,
  type ClaimTab,
  claimsPlaceOf,
  claimsRead,
  contentsRead,
  fieldsRead,
  questionFindingsRead,
  roundActsRead,
  SPAN_BACK,
} from './reads.ts'

// Everything the page of a round's claims stands on, kept current by the
// batch's wake-ups.

export type ContentsDto = ApiResult<typeof assessmentApi, 'assessment', 'getClaimContents'>
export type ClaimsDto = ApiResult<typeof assessmentApi, 'assessment', 'listClaims'>
export type ClaimDto = ClaimsDto['items'][number]
export type RoundActsDto = ApiResult<typeof assessmentApi, 'assessment', 'listRoundActs'>
export type RoundActDto = RoundActsDto['items'][number]
export type RoundFindingsDto = ApiResult<typeof assessmentApi, 'assessment', 'getRoundFindings'>
export type FindingsDto = ApiResult<typeof assessmentApi, 'assessment', 'getQuestionFindings'>
export type ClaimantDto = ContentsDto['people'][number]

/** the wake-ups after which what was filed, or how it stands, may have changed */
const MOVES = [
  'sync',
  'phase-changed',
  'entries-changed',
  'result-changed',
  'review-inbox-changed',
  'review-instance-changed',
  'item-changed',
] as const

/** how old what is worth another look may be: working it out goes over every claim there is */
const FINDINGS_FRESH = 60_000

/** what has to be read again once a claim was dealt with, here or by somebody else */
export const useClaimsRefresh = (batchId: string): ((stale: (key: QueryKey) => void) => void) => {
  const query = useApiQuery(assessmentApi)
  const params = { batchId }
  return (stale) => {
    stale(query.assessment.getClaimContents.key({ params, query: {} }))
    stale(query.assessment.listClaims.key({ params, query: {} }))
    stale(query.assessment.listRoundActs.key({ params, query: {} }))
  }
}

/** where the page stands, by its address */
export const useClaimsPlace = () => {
  const [view] = usePageQueryState('view')
  const [item] = usePageQueryState('item')
  const [tab] = usePageQueryState('tab')
  const [who] = usePageQueryState('who')
  const [basis] = usePageQueryState('basis')
  const [check] = usePageQueryState('check')
  const [by] = usePageQueryState('by')
  const [on] = usePageQueryState('on')
  const [groups] = usePageQueryState('groups')
  const [when] = usePageQueryState('when')
  const [claim] = usePageQueryState('claim')
  const [q] = usePageQueryState('q')
  const [f] = usePageQueryState('f')
  const [sort] = usePageQueryState('sort')
  const [unit] = usePageQueryState('unit')
  const [page] = usePageQueryState('page')
  const [cols] = usePageQueryState('cols')
  return useMemo(() => {
    const said: Record<string, string> = {
      ...{ view, item, tab, who, basis, check, by, on, groups, when, claim },
      ...{ q, f, sort, unit, page, cols },
    }
    return claimsPlaceOf((key) => said[key])
  }, [
    view,
    item,
    tab,
    who,
    basis,
    check,
    by,
    on,
    groups,
    when,
    claim,
    q,
    f,
    sort,
    unit,
    page,
    cols,
  ])
}

export function useRoundClaims(batch: BatchDto) {
  const batchId = batch.id
  const place = useClaimsPlace()
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const zone = useClockZone()
  const now = useNow()
  const refresh = useClaimsRefresh(batchId)
  const line = useBatchLive(batchId, ({ kinds, stale }) => {
    if (MOVES.some((kind) => kinds.has(kind))) refresh(stale)
  })
  // never without a poll: `live` proves the hop from here to the server, not
  // the one behind it, and a wake-up lost between them must decay into a late
  // look rather than a page that stands still
  const refetchInterval = line.live ? 60_000 : 30_000
  const params = { batchId }
  const { view, itemId } = place
  const contents = useQuery({
    ...query.assessment.getClaimContents.queryOptions(contentsRead(batchId, place)),
    refetchInterval,
    // the figures of the people before stay until those of these are here
    placeholderData: (before) => before,
  })
  const items = useQuery(query.assessment.listItems.queryOptions({ params }))
  const groups = useQuery(query.assessment.listScoreGroups.queryOptions({ params }))
  const item = items.data?.items.find((one) => one.id === itemId)
  // what the claims are read as depends on what they are of: all of them have
  // no fields in common, and a question that is no longer asked calls for nothing
  const tabs = CLAIM_TABS.filter(
    (one) =>
      one === 'records' ||
      (one === 'fields' ? itemId !== null : itemId === null || item?.status !== 'voided'),
  )
  const tab: ClaimTab = tabs.includes(place.tab) ? place.tab : 'records'
  /** the rows of the choice before stay, as long as they have the same columns */
  const sameQuestion = <Data>(
    before: Data | undefined,
    asked: { queryKey: QueryKey } | undefined,
  ) =>
    (asked?.queryKey.at(-1) as { query?: { itemId?: string } } | undefined)?.query?.itemId ===
    (itemId ?? undefined)
      ? before
      : undefined
  const claims = useQuery({
    ...query.assessment.listClaims.queryOptions(claimsRead(batchId, place)),
    // what stands over the sheet is counted from it whichever way it is read
    enabled: view === 'claims' && tab !== 'fields',
    refetchInterval,
    placeholderData: sameQuestion,
  })
  const fields = useQuery({
    ...query.assessment.listClaims.queryOptions(fieldsRead(batchId, itemId ?? '', place)),
    enabled: view === 'claims' && itemId !== null && tab === 'fields',
    refetchInterval,
    placeholderData: sameQuestion,
  })
  const since = place.span === null ? null : dayBegan(now, zone, SPAN_BACK[place.span])
  const acts = useQuery({
    ...query.assessment.listRoundActs.queryOptions(roundActsRead(batchId, place, since)),
    enabled: view === 'acts',
    refetchInterval,
    placeholderData: (before) => before,
  })
  const findings = useQuery({
    ...query.assessment.getRoundFindings.queryOptions({ params }),
    staleTime: FINDINGS_FRESH,
  })
  const ofQuestion = useQuery({
    ...query.assessment.getQuestionFindings.queryOptions(
      questionFindingsRead(batchId, itemId ?? '', place),
    ),
    enabled: view === 'claims' && itemId !== null && tab === 'checks',
    staleTime: FINDINGS_FRESH,
    placeholderData: (before, asked) =>
      (asked?.queryKey.at(-1) as { params?: { itemId?: string } } | undefined)?.params?.itemId ===
      itemId
        ? before
        : undefined,
  })
  const counts = useMemo(
    () => new Map((contents.data?.items ?? []).map((one) => [one.itemId, one] as const)),
    [contents.data],
  )
  const tree = useMemo(() => {
    const has = (item: { readonly id: string }) =>
      item.id === itemId || (counts.get(item.id)?.all ?? 0) > 0
    return questionTreeOf(
      // A question people file on is here whether or not anybody has. What
      // the office records is here once it has recorded something, what was
      // withdrawn for the claims it has, and what was never asked not at all.
      (items.data?.items ?? []).filter(
        (item) =>
          (item.status === 'active' && opensTo(item, 'participant')) ||
          (item.status !== 'draft' && has(item)),
      ),
      groups.data?.groups ?? [],
    )
  }, [items.data, groups.data, counts, itemId])
  return {
    batch,
    place,
    now,
    /** the question whose claims are read, and the ways they can be */
    item,
    tabs,
    tab,
    /** the claims as the open tab reads them */
    page: tab === 'fields' ? fields.data : claims.data,
    contents,
    counts,
    items: items.data?.items ?? [],
    groups: groups.data?.groups ?? [],
    tree,
    claims,
    fields,
    acts,
    since,
    findings,
    ofQuestion,
    /** everything that lists claims is read again, what is worth another look included */
    refresh: () => {
      refresh((key) => void queryClient.invalidateQueries({ queryKey: key }))
      void queryClient.invalidateQueries({
        queryKey: query.assessment.getRoundFindings.key({ params }),
      })
      if (itemId !== null)
        void queryClient.invalidateQueries({
          queryKey: query.assessment.getQuestionFindings.key({
            params: { batchId, itemId },
            query: {},
          }),
        })
    },
  }
}

export type RoundClaims = ReturnType<typeof useRoundClaims>
