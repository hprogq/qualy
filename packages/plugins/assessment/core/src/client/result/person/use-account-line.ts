import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { assessmentApi } from '../../api.ts'
import { useBatchLive } from '../../live.ts'
import { useDeskRefresh } from '../../review/desk/use-desk.ts'
import { ROSTER_MAX_WAIT, ROSTER_SETTLE, settler, SYNC_FRESH } from '../../roster/live-settle.ts'

/**
 * Keeps an account, and the list beside it, current while the round is open.
 *
 * Wake-ups carry no facts - they say "read again" - so each kind names
 * exactly what it could have changed. Invalidating everything on every event
 * would throw away the roster, the paper and the batch on a wake-up about one
 * claim, which is a page that flickers for no reason.
 */
export const useAccountLine = ({
  batchId,
  participantId,
  onListMoved,
}: {
  batchId: string
  participantId: string
  onListMoved: (() => void) | undefined
}) => {
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  // what waits on this reader's own review is marked in the claims half; the
  // queue behind it moves with the same wake-ups the review pages hear
  const refreshQueue = useDeskRefresh(batchId)

  // What somebody's claims wait on moves with every claim and round in the
  // round, and the list beside the account says it on each row: it is read
  // again once a burst of wake-ups has gone quiet, and at the latest a few
  // seconds after it began, never once per wake-up. The list itself says
  // which of its pages are worth reading now.
  const listMoved = useRef(onListMoved)
  listMoved.current = onListMoved
  const rosterStirred = useMemo(
    () =>
      settler<null>({
        settle: ROSTER_SETTLE,
        maxWait: ROSTER_MAX_WAIT,
        fire: () => listMoved.current?.(),
      }),
    [],
  )
  useEffect(() => () => rosterStirred.cancel(), [rosterStirred])

  return useBatchLive(batchId, ({ kinds, stale }) => {
    const account = () => {
      stale(
        query.assessment.listParticipantEntries.key({
          params: { batchId, participantId },
          query: {},
        }),
      )
      stale(query.assessment.getParticipantResult.key({ params: { batchId, participantId } }))
    }
    // A line just opened: whatever was read before it may have moved while
    // nobody was listening. What is being read right now, or was read a
    // moment ago - the page opening, the next person stepped to - has not,
    // and reading it again would only read the page twice.
    if (kinds.has('sync')) {
      const lately = Date.now() - SYNC_FRESH
      void queryClient.invalidateQueries({
        queryKey: query.assessment.key(),
        predicate: (read) =>
          read.state.fetchStatus !== 'fetching' && read.state.dataUpdatedAt < lately,
      })
    }
    // a phase that may have moved what staff may do
    if (kinds.has('phase-changed')) stale(query.assessment.key())
    // A decision changes both what the claim says and what it counts for,
    // and takes the round it closed out of whoever's queue it was in.
    // Anybody's claim in the round - a saved draft as often as not - may
    // move the account, but a queue only moves on a round, and every write
    // that moves one says so in its own wake-up.
    const decided = kinds.has('review-instance-changed')
    if (decided || kinds.has('entries-changed') || kinds.has('result-changed')) account()
    // somebody else took a round off a queue this reader shares
    if (decided || kinds.has('review-inbox-changed')) refreshQueue(stale)
    if (decided || kinds.has('entries-changed')) rosterStirred.wake(null)
    // the paper itself moved: the ledger is grouped by it, and every amount
    // is computed from the arithmetic it carries
    if (kinds.has('item-changed')) {
      stale(query.assessment.listItems.key({ params: { batchId } }))
      stale(query.assessment.listScoreGroups.key({ params: { batchId } }))
      stale(query.assessment.getParticipantResult.key({ params: { batchId, participantId } }))
    }
  })
}
