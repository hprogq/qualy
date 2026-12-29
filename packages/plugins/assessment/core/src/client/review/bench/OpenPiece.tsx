import { UiSlot } from '@qualy/web-runtime'
import { type ReviewPieceFrame, reviewPieceSlot } from '../../../surfaces.ts'
import type { ReviewDto } from '../dto.ts'
import { calledOf } from './called.ts'
import { PieceFrame } from './PieceFrame.tsx'

const frame = (own: ReviewPieceFrame) => <PieceFrame {...own} />

/** something another plugin keeps, read at length where the papers of a claim lie */
export function OpenPiece({ review, piece }: { review: ReviewDto; piece: string }) {
  return (
    <UiSlot
      token={reviewPieceSlot}
      context={{
        instanceId: review.id,
        batchId: review.batchId,
        itemId: review.itemId,
        called: calledOf(review),
        piece,
        frame,
      }}
    />
  )
}
