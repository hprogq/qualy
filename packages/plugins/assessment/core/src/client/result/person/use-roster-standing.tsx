import { useQueryClient } from '@tanstack/react-query'
import { Effect } from 'effect'
import { type ReactNode, useState } from 'react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import * as m from '#messages'
import { assessmentApi } from '../../api.ts'
import type { ParticipantDto } from './model.ts'

/**
 * Taking somebody off the round, or putting them back.
 *
 * It belongs to the person rather than to the list: the list is how somebody
 * is found, and this is the page that says what taking them off would leave
 * behind. The page stays as the reader steps from one person to the next -
 * back and forward included, which a modal question does not stop - so the
 * question remembers whom it was asked about, and a change still on its way
 * belongs to whoever it was asked for.
 */
export const useRosterStanding = ({
  batchId,
  participantId,
  participant,
  offered,
}: {
  batchId: string
  participantId: string
  participant: ParticipantDto | undefined
  /** whether this reader may, in the round as it stands */
  offered: boolean
}): { readonly key: ReactNode; readonly dialog: ReactNode } => {
  const query = useApiQuery(assessmentApi)
  const api = useApi(assessmentApi)
  const queryClient = useQueryClient()
  const [excluding, setExcluding] = useState<string | null>(null)
  if (excluding !== null && excluding !== participantId) setExcluding(null)
  const setStatus = useApiMutation({
    mutationFn: ({
      status,
      participantId: who,
    }: {
      status: 'active' | 'excluded'
      participantId: string
    }) =>
      api.assessment
        .setParticipantStatus({
          params: { batchId, participantId: who },
          payload: { status },
        })
        .pipe(Effect.map((answer) => ({ ...answer, status }))),
    onSuccess: (answer: { status: 'active' | 'excluded' }) => {
      setExcluding(null)
      toast.success((answer.status === 'excluded' ? m.toast_excluded : m.toast_restored)())
      void queryClient.invalidateQueries({ queryKey: query.assessment.key() })
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          toast.error(m.error_batchNotFound())
          return
        case 'ASSESSMENT_BATCH_READ_ONLY':
          toast.error(m.error_batchReadOnly())
          return
        case 'ASSESSMENT_PARTICIPANT_INVALID':
          toast.error(m.error_participantInvalid())
          return
        case 'ASSESSMENT_PARTICIPANT_NOT_FOUND':
          toast.error(m.error_participantNotFound())
          return
        default:
          assertNever(error)
      }
    },
  })
  const excluded = participant?.status === 'excluded'
  const changing = setStatus.isPending && setStatus.variables.participantId === participantId
  return {
    key:
      offered && participant !== undefined ? (
        <Button
          size="sm"
          variant="outline"
          data-testid="participant-standing"
          disabled={changing}
          onClick={() =>
            excluded
              ? setStatus.mutate({ status: 'active', participantId })
              : // taking somebody off is worth a question, because what it
                // keeps is not obvious
                setExcluding(participantId)
          }
        >
          {(excluded ? m.roster_restore : m.roster_exclude)()}
        </Button>
      ) : null,
    dialog: (
      <ConfirmDialog
        open={excluding !== null && excluding === participantId}
        title={m.roster_excludeTitle({ name: participant?.displayName ?? '' })}
        description={m.roster_excludeBody()}
        confirmLabel={m.roster_exclude()}
        cancelLabel={commonMessages.action_cancel()}
        pending={changing}
        tone="destructive"
        onConfirm={() => {
          if (excluding !== null) setStatus.mutate({ status: 'excluded', participantId: excluding })
        }}
        onCancel={() => setExcluding(null)}
      />
    ),
  }
}
