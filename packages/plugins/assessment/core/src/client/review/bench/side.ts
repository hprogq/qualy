import type { ReviewDto } from '../dto.ts'

/** what stands beside a claim, one at a time */
export type SideFace = 'basis' | 'course' | 'others'

export const SIDE_FACES: readonly SideFace[] = ['basis', 'course', 'others']

/**
 * The one that opens by itself is what the claim is judged by. Why it stands
 * here again is among its fields, and the whole of how it came is a press
 * away; whoever may read no more than that is shown it at once.
 */
export const firstFace = (review: ReviewDto): SideFace =>
  review.context === null ? 'course' : 'basis'
