'use client'
import type { ReviewPieceContext } from '@qualy/plugin-assessment/surfaces'
import { ClauseSheet } from '../reading/ClauseSheet.tsx'
import { DictionarySheet } from './DictionarySheet.tsx'
import { clauseOfPiece, dictionaryOfPiece } from './pieces.ts'
import { useClaimBasis } from './use-claim-basis.ts'

/** a clause or a dictionary opened where the papers of a claim lie */
export default function ClausePiece({ context }: { context: ReviewPieceContext }) {
  const { instanceId, itemId, called, piece, frame } = context
  const { data } = useClaimBasis(instanceId, itemId)
  const [clauseId, dictionaryId] = [clauseOfPiece(piece), dictionaryOfPiece(piece)]
  const clause = data?.clauses.find(({ id }) => id === clauseId)
  if (clause !== undefined) return <ClauseSheet itemId={itemId} clause={clause} frame={frame} />
  const dictionary = data?.dictionaries.find(({ id }) => id === dictionaryId)
  return dictionary === undefined ? null : (
    <DictionarySheet
      instanceId={instanceId}
      dictionary={dictionary}
      called={called ?? ''}
      frame={frame}
    />
  )
}
