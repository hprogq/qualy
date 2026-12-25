import type { ReviewDto } from '../dto.ts'
import { revisitOf } from './route.ts'

/** what stands beside a claim, one at a time */
export type SideFace = 'basis' | 'course' | 'others'

export const SIDE_FACES: readonly SideFace[] = ['basis', 'course', 'others']

/**
 * The one that opens by itself: how it came to be here, where the claim has
 * been judged before or was handed on, and otherwise what it is judged by.
 */
export const firstFace = (review: ReviewDto): SideFace =>
  review.context === null ||
  review.roundNo > 1 ||
  review.chain.route === 'escalation' ||
  revisitOf(review) !== null
    ? 'course'
    : 'basis'
