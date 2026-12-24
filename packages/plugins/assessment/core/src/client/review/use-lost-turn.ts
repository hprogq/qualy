import { useEffect, useRef } from 'react'
import type { Message } from '@qualy/i18n-contract'
import { toast } from '@qualy/ui/toast'
import { isApiErrorCode } from '@qualy/web-i18n'
import * as m from '#messages'
import type { ReviewDto } from './model.ts'
import type { Sitting } from './use-sitting.ts'

/** the closest thing to a cause a round that is gone can still say */
const causeOf = (review: ReviewDto | undefined): Message => {
  switch (review?.outcome) {
    case 'cancelled':
      return m.review_goneWithdrawn
    case 'superseded':
      return m.review_goneRerouted
    case 'subject-excluded':
      return m.review_goneExcluded
    default:
      return review?.state === 'completed' ? m.review_goneDecided : m.review_goneBody
  }
}

/**
 * Whether a round that was this reader's to decide stopped being so under
 * them - settled elsewhere, withdrawn, re-routed.
 *
 * Two ways the server says it, depending on who is asking: an ordinary
 * reviewer's refetch turns not-found, an administrator's succeeds and comes
 * back terminal with canDecide gone. Neither is the 404 a wrong address
 * deserves - the reader is mid-thought over this very filing, possibly
 * mid-sentence in a dialog - so the workbench stands, wearing the fact, and
 * nothing typed goes anywhere. A settled round opened cold was never this
 * sitting's turn, so nothing fires there.
 */
export const useLostTurn = ({
  instanceId,
  review,
  error,
  sitting,
}: {
  instanceId: string
  review: ReviewDto | undefined
  /** what the last reading of the round failed with */
  error: unknown
  sitting: Sitting
}): { readonly lost: boolean; readonly because: Message } => {
  const mine = useRef(new Set<string>())
  useEffect(() => {
    if (review?.capabilities.canDecide) mine.current.add(instanceId)
  }, [instanceId, review?.capabilities.canDecide])
  const lost =
    review !== undefined &&
    !sitting.decided.has(instanceId) &&
    mine.current.has(instanceId) &&
    ((error !== null &&
      (isApiErrorCode(error, 'ASSESSMENT_REVIEW_NOT_FOUND') ||
        isApiErrorCode(error, 'ASSESSMENT_REVIEW_CONFLICT'))) ||
      (review.state === 'completed' && !review.capabilities.canDecide))
  const because = causeOf(review)

  // Said out loud once, over whatever dialog the reader is writing in - the
  // banner may be standing behind it. And a decision waiting out its undo
  // window aims at a round that no longer exists; taking it back now turns
  // a five-seconds-later conflict into a sentence.
  const told = useRef(new Set<string>())
  useEffect(() => {
    if (!lost || told.current.has(instanceId)) return
    told.current.add(instanceId)
    toast.info(because())
    // only if what is waiting belongs to the round that was lost. A decision
    // staged on one round and a turn lost on the next are two different
    // rounds, and taking the first one back would quietly discard a decision
    // that was still perfectly good.
    if (sitting.pending?.instanceId === instanceId) {
      sitting.drop()
      toast.info(m.review_goneUndone())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lost])

  return { lost, because }
}
