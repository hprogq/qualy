import type { ReactNode } from 'react'
import { useLingering } from '@qualy/ui/use-lingering'
import { responseRuleOf } from '../deadline/rule.ts'
import type { BatchDto } from '../phase/model.ts'
import { ApproveDialog } from './decide/ApproveDialog.tsx'
import { EscalateDialog } from './decide/EscalateDialog.tsx'
import { RejectDialog } from './decide/RejectDialog.tsx'
import type { WordedDecision } from './decide/worded.ts'
import type { ReviewDto } from './model.ts'
import { SupplementDialog, type WordedSupplement } from './SupplementDialog.tsx'
import type { DraftReceipt } from './use-draft.ts'
import type { Sitting } from './use-sitting.ts'

export type DeskAct = 'approve' | 'reject' | 'escalate' | 'supplement'

/**
 * The panel of whichever act is being written.
 *
 * Remade whenever the round, its stage or the words that came back move: a
 * panel stays mounted while it shuts, and without that the send-back written
 * for one filing opened again on the one after it.
 */
export function DeskDialogs({
  act,
  review,
  stage,
  reasons,
  response,
  sitting,
  caution,
  onClose,
  onDecide,
  onAsk,
}: {
  act: DeskAct | null
  review: ReviewDto
  /** where the round stood when the act was opened */
  stage: { readonly route: 'normal' | 'escalation'; readonly stageId: string } | null
  reasons: BatchDto['reviewReasons']
  /** how the round gives time to answer, as the round says it now */
  response: BatchDto['response']
  sitting: Sitting
  /** a last quiet word above the act */
  caution: ReactNode
  onClose: () => void
  onDecide: (
    decision: 'approve' | 'reject' | 'escalate',
    worded: WordedDecision,
    receipt?: Promise<DraftReceipt | null>,
  ) => void
  onAsk: (worded: WordedSupplement, receipt?: Promise<DraftReceipt | null>) => void
}) {
  // which panel to keep drawn while it shuts; a conditionally mounted one
  // vanishes instead of closing, and only the way in ever looks right
  const drawn = useLingering(act)
  if (drawn === null) return null
  const at = `${stage?.route}:${stage?.stageId}`
  const draftStage = stage ?? review.chain
  if (drawn === 'supplement') {
    const held = sitting.heldAsk(review.id)
    return (
      <SupplementDialog
        key={`${review.id}:${at}:${held === undefined ? 'fresh' : 'held'}`}
        open={act === 'supplement'}
        instanceId={review.id}
        stage={draftStage}
        rule={responseRuleOf({ response })}
        revisits={review.events.some(
          (event) => event.kind === 'appealed' || event.kind === 'reopened',
        )}
        {...(held === undefined ? {} : { initial: held })}
        onClose={onClose}
        onConfirm={onAsk}
      />
    )
  }
  const held = sitting.heldDecision(review.id, drawn)
  const words = held === undefined ? 'fresh' : 'held'
  const common = {
    open: act === drawn,
    review,
    ...(held === undefined ? {} : { initial: held }),
    onClose,
    onConfirm: (worded: WordedDecision, receipt?: Promise<DraftReceipt | null>) =>
      onDecide(drawn, worded, receipt),
  }
  switch (drawn) {
    case 'approve':
      return (
        <ApproveDialog
          // drafts belong to one determination, never to the next
          key={`${review.id}:${at}:${review.recognitionForm?.locked?.hash ?? 'open'}:${words}`}
          {...common}
          draftStage={draftStage}
          caution={caution}
        />
      )
    case 'reject':
      return (
        <RejectDialog
          key={`${review.id}:${at}:${words}`}
          {...common}
          draftStage={draftStage}
          reasons={reasons.reject}
          caution={caution}
        />
      )
    case 'escalate':
      return <EscalateDialog key={`${review.id}:${words}`} {...common} reasons={reasons.escalate} />
  }
}
