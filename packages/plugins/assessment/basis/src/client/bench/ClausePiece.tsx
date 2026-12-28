'use client'
import type { ReviewPieceContext } from '@qualy/plugin-assessment/surfaces'
import { ClauseSheet } from '../reading/ClauseSheet.tsx'
import { clauseOfPiece } from './clause-piece.ts'
import { useClaimBasis } from './use-claim-basis.ts'

/** a clause opened where the papers of a claim lie */
export default function ClausePiece({ context }: { context: ReviewPieceContext }) {
  const { instanceId, itemId, piece } = context
  const { data } = useClaimBasis(instanceId, itemId)
  const id = clauseOfPiece(piece)
  const clause = data?.clauses.find((one) => one.id === id)
  return clause === undefined ? null : <ClauseSheet itemId={itemId} clause={clause} />
}
