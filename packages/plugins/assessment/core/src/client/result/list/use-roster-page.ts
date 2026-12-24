import { keepPreviousData, type QueryKey, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useHandedQueryState } from '@qualy/web-runtime/query-hydration'
import type { BatchLiveEvent } from '../../../api/batches.ts'
import { assessmentApi } from '../../api.ts'
import { useBatchLive } from '../../live.ts'
import { ROSTER_MAX_WAIT, ROSTER_SETTLE, settler, SYNC_FRESH } from '../../roster/live-settle.ts'
import { rosterQueryOf, type RosterView } from '../../roster/roster-view.ts'

/**
 * The wake-ups that can move somebody's total, rather than only what they
 * wait on. A `sync`, which opens every connection, is weighed on its own.
 */
const MOVES_TOTALS: ReadonlySet<BatchLiveEvent['kind']> = new Set([
  'entries-changed',
  'review-instance-changed',
  'item-changed',
  'result-changed',
])

/**
 * One page of the roster and what everybody on it came to, kept current
 * while the round is open.
 *
 * The rows are what somebody came for, and they must not wait on arithmetic:
 * the page's totals are asked for once its rows are known and never before.
 */
export const useRosterPage = (
  batchId: string,
  view: RosterView,
  /** what else on the page a line that opened again may have missed news of */
  beside: readonly QueryKey[],
) => {
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const pageRows = query.assessment.listParticipantAccounts.queryOptions({
    params: { batchId },
    query: rosterQueryOf(view),
  })
  const participants = useQuery({
    ...pageRows,
    // the rows of the page being left stay up until the next one arrives,
    // so turning a page does not blank the table
    placeholderData: keepPreviousData,
  })
  // one list per answer, so what is measured from the rows is measured once
  const rows = useMemo(() => participants.data?.items ?? [], [participants.data])

  const ids = rows.map((row) => row.id)
  const pageScores = query.assessment.listParticipantScores.queryOptions({
    params: { batchId },
    query: { participantIds: ids },
  })
  const scoreEnabled = ids.length > 0 && !participants.isPlaceholderData
  const read = useQuery({ ...pageScores, enabled: scoreEnabled })
  const handed = useHandedQueryState<typeof read.data>(pageScores.queryKey)
  const answers = (handed === undefined ? read.data : handed?.data)?.scores ?? []

  // Live: a claim that moved changes what somebody is waiting on and what
  // they have, so the page and its totals are read again. A burst of
  // wake-ups - a reviewer working down a queue - is one re-read rather than
  // one per event, and never waits past the burst's longest wait: each
  // re-read of the totals is a page of accounts. Only this page's own
  // question is asked again; a person somebody asked about alone is not
  // re-asked with it: their answer gives way to the page's newer one where
  // that says something about them, and they are asked about alone again
  // only where it defers them once more (RosterScore). Each wake-up is
  // gathered as whether it may move a total.
  const latest = useRef({ rows: pageRows.queryKey, scores: pageScores.queryKey, beside })
  latest.current = { rows: pageRows.queryKey, scores: pageScores.queryKey, beside }
  const [movedAt, setMovedAt] = useState(0)
  const live = useMemo(
    () =>
      settler<boolean>({
        settle: ROSTER_SETTLE,
        maxWait: ROSTER_MAX_WAIT,
        fire: (moves) => {
          void queryClient.invalidateQueries({
            queryKey: query.assessment.listParticipantAccounts.key(),
          })
          if (moves.some(Boolean)) {
            setMovedAt(Date.now())
            void queryClient.invalidateQueries({ queryKey: latest.current.scores, exact: true })
          }
        },
      }),
    [queryClient, query],
  )
  useEffect(() => () => live.cancel(), [live])
  // A line that has just opened finds whatever was read before it may have
  // moved while nobody was listening - after a reconnect, the rows and their
  // totals both. What is being read right now, or was read a moment ago,
  // has not: the page has only just asked for its rows and totals, and
  // asking again would work out the whole page twice.
  useBatchLive(batchId, ({ kinds, stale }) => {
    if (kinds.has('sync')) {
      const lately = Date.now() - SYNC_FRESH
      // read at some point, not being read now, and not a moment ago; what
      // has never been read is read when it is first asked for
      const behind = (key: QueryKey) => {
        const state = queryClient.getQueryState(key)
        return (
          state !== undefined &&
          state.dataUpdatedAt > 0 &&
          state.fetchStatus !== 'fetching' &&
          state.dataUpdatedAt < lately
        )
      }
      const totals = behind(latest.current.scores)
      if (totals || behind(latest.current.rows)) live.wake(totals)
      // and what the roster is waiting on its administrator for, on the
      // same terms: a question's steps or the organization may have moved
      for (const key of latest.current.beside) {
        if (behind(key)) void queryClient.invalidateQueries({ queryKey: key, exact: true })
      }
    }
    // a question's review steps changed: who they find nowhere may have too
    if (kinds.has('item-changed'))
      stale(query.assessment.reviewAlerts.key({ params: { batchId }, query: {} }))
    // a queue or a plan moving changes nothing on this list
    const others = [...kinds].filter(
      (kind) => kind !== 'sync' && kind !== 'plan-changed' && kind !== 'review-inbox-changed',
    )
    if (others.length > 0) live.wake(others.some((kind) => MOVES_TOTALS.has(kind)))
  })

  return {
    participants,
    rows,
    total: participants.data?.total ?? 0,
    page: participants.data?.page ?? view.page,
    /** when something last happened that may have moved a total */
    movedAt,
    scores: {
      of: new Map(answers.map((one) => [one.participantId, one])),
      answeredAt: handed === undefined ? read.dataUpdatedAt : (handed?.dataUpdatedAt ?? 0),
      waiting:
        handed === undefined
          ? read.isPending && read.fetchStatus !== 'idle'
          : handed === null && scoreEnabled,
      error: handed === undefined ? read.error : handed?.error,
      // the scoring service down answers as one row saying so and the rest
      // deferred, which is a page without totals as surely as a failed question
      serviceDown: answers.some(
        (one) => one.state === 'unavailable' && one.reason === 'scoring-unavailable',
      ),
      asking: handed === undefined && read.isFetching,
      askAgain: () => void read.refetch(),
    },
  }
}
