import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from '@qualy/ui/toast'
import { assertNever } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import * as m from '#messages'
import { assessmentApi } from '../../api.ts'
import { type PlacementDecision, PlacementDialog } from '../../roster/PlacementDialog.tsx'

/** settling what the organization has changed about people since the round admitted them */
export const usePlacementDecisions = (batchId: string) => {
  const query = useApiQuery(assessmentApi)
  const api = useApi(assessmentApi)
  const queryClient = useQueryClient()
  const [reconciling, setReconciling] = useState(false)
  const invalidate = () => queryClient.invalidateQueries({ queryKey: query.assessment.key() })
  const reconcile = useApiMutation({
    mutationFn: (input: { decisions: readonly PlacementDecision[]; reason: string }) =>
      api.assessment.reconcileParticipantPlacements({
        params: { batchId },
        payload: {
          decisions: [...input.decisions],
          ...(input.reason !== '' ? { reason: input.reason } : {}),
        },
      }),
    onSuccess: (result: { synced: number; kept: number }) => {
      toast.success(m.placement_settled({ count: result.synced + result.kept }))
      void invalidate()
    },
    // a refusal is about what the dialog shows, so it is said there and the
    // differences are read again: one that moved on is shown as it is now
    onError: (error) => {
      let failure: string
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          failure = m.error_batchNotFound()
          break
        case 'ASSESSMENT_BATCH_READ_ONLY':
          failure = m.error_batchReadOnly()
          break
        case 'ASSESSMENT_PARTICIPANT_INVALID':
          failure = m.error_participantInvalid()
          break
        case 'ASSESSMENT_PARTICIPANT_NOT_FOUND':
          failure = m.error_participantNotFound()
          break
        case 'ASSESSMENT_PARTICIPANT_PLACEMENT_CHANGED':
          failure = m.error_participantPlacementChanged()
          break
        default:
          assertNever(error)
      }
      toast.error(failure)
      void invalidate()
    },
  })
  return {
    open: () => setReconciling(true),
    dialog: (
      <PlacementDialog
        batchId={batchId}
        open={reconciling}
        pending={reconcile.isPending}
        onDecide={(decisions, reason) => reconcile.mutate({ decisions, reason })}
        onClose={() => setReconciling(false)}
      />
    ),
  }
}
