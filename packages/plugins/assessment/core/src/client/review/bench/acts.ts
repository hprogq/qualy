import type { Message } from '@qualy/i18n-contract'
import type { ReviewDto } from '../dto.ts'
import * as m from '#messages'

/** the four things a reviewer may do with a claim */
export type BenchAct = keyof Pick<
  ReviewDto['actions'],
  'approve' | 'reject' | 'escalate' | 'supplement'
>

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
