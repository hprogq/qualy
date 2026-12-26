import type { Message } from '@qualy/i18n-contract'
import type { ReviewDto } from '../dto.ts'
import * as m from '#messages'

/** the four things a reviewer may do with a claim */
export type BenchAct = keyof Pick<
  ReviewDto['actions'],
  'approve' | 'reject' | 'escalate' | 'supplement'
>

/** which end of the foot its key is at, and so which corner its window opens in */
export const END_OF: Readonly<Record<BenchAct, 'start' | 'end'>> = {
  supplement: 'start',
  escalate: 'start',
  reject: 'end',
  approve: 'end',
}

const BLOCKED: Readonly<Record<string, Message>> = {
  'no-route': m.review_blockedNoRoute,
  'route-closed': m.review_blockedRouteClosed,
  'phase-closed': m.review_blockedPhaseClosed,
  'route-end': m.review_blockedRouteEnd,
}

/** why an act may not be done now; undefined where it may */
export const whyNot = (review: ReviewDto, act: BenchAct): string | undefined => {
  const { state, reason } = review.actions[act]
  return state === 'available'
    ? undefined
    : (BLOCKED[reason ?? ''] ?? m.review_blockedUnavailable)()
}
