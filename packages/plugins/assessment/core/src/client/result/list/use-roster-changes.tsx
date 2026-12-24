import { useQueryClient } from '@tanstack/react-query'
import { Effect } from 'effect'
import { useState } from 'react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import { assertNever, type UseCaseApiFailure } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import * as m from '#messages'
import { assessmentApi } from '../../api.ts'
import { AddPeopleDialog } from '../../roster/AddPeopleDialog.tsx'
import type { AdmissionOutcomeFacts } from '../../roster/AdmissionOutcome.tsx'
import { ImportDialog } from '../../roster/ImportDialog.tsx'
import { UnreachableDialog } from '../../roster/UnreachableDialog.tsx'
import type { RosterRowDto } from './model.ts'

/** putting people on the roster, taking them off it, and putting them back */
export const useRosterChanges = ({
  batchId,
  onOpen,
}: {
  batchId: string
  onOpen: (participantId: string) => void
}) => {
  const query = useApiQuery(assessmentApi)
  const api = useApi(assessmentApi)
  const queryClient = useQueryClient()
  const [failure, setFailure] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [excluding, setExcluding] = useState<{ id: string; name: string } | null>(null)
  const [unreachableOpen, setUnreachableOpen] = useState(false)
  // targeted invalidation: only this plugin's reads, never the whole cache
  const invalidate = () => queryClient.invalidateQueries({ queryKey: query.assessment.key() })
  const onError = (
    error: UseCaseApiFailure<
      Effect.Error<
        ReturnType<
          | typeof api.assessment.addParticipants
          | typeof api.assessment.importParticipants
          | typeof api.assessment.setParticipantStatus
        >
      >
    >,
  ) => {
    switch (error._tag) {
      case 'ASSESSMENT_BATCH_NOT_FOUND':
        setFailure(m.error_batchNotFound())
        return
      case 'ASSESSMENT_BATCH_READ_ONLY':
        setFailure(m.error_batchReadOnly())
        return
      case 'ASSESSMENT_BATCH_REFERENCE_INVALID':
        setFailure(m.error_batchReferenceInvalid())
        return
      case 'ASSESSMENT_PARTICIPANT_INVALID':
        setFailure(m.error_participantInvalid())
        return
      case 'ASSESSMENT_PARTICIPANT_NOT_FOUND':
        setFailure(m.error_participantNotFound())
        return
      default:
        assertNever(error)
    }
  }
  // What people put on the roster leave it with, where there is something
  // to say, stays in the dialog that put them there until the reader is done
  // with it; otherwise the dialog closes on a toast, as it always has.
  const [added, setAdded] = useState<AdmissionOutcomeFacts | null>(null)
  const [imported, setImported] = useState<AdmissionOutcomeFacts | null>(null)
  const warns = (facts: AdmissionOutcomeFacts) =>
    (facts.cannotSubmit ?? 0) > 0 || (facts.systemAccounts ?? 0) > 0
  const addPeople = useApiMutation({
    mutationFn: (userIds: readonly string[]) =>
      api.assessment.addParticipants({
        params: { batchId },
        payload: { userIds: [...userIds] },
      }),
    onMutate: () => setFailure(null),
    onSuccess: (result: AdmissionOutcomeFacts) => {
      if (warns(result)) setAdded(result)
      else {
        setAdding(false)
        toast.success(m.toast_added({ count: result.added }))
      }
      void invalidate()
    },
    onError,
  })
  const importPeople = useApiMutation({
    mutationFn: (selection: { orgNodeIds: readonly string[]; userTypeIds: readonly string[] }) =>
      api.assessment.importParticipants({
        params: { batchId },
        payload: {
          orgNodeIds: [...selection.orgNodeIds],
          userTypeIds: [...selection.userTypeIds],
        },
      }),
    onMutate: () => setFailure(null),
    onSuccess: (result: AdmissionOutcomeFacts) => {
      if (warns(result)) setImported(result)
      else {
        setImporting(false)
        toast.success(m.toast_imported({ count: result.added }))
      }
      void invalidate()
    },
    onError,
  })
  const closeAdding = () => {
    setAdding(false)
    setAdded(null)
  }
  const closeImporting = () => {
    setImporting(false)
    setImported(null)
  }
  // from what a write just said to the questions and people concerned
  const review = () => {
    closeAdding()
    closeImporting()
    setUnreachableOpen(true)
  }

  const setStatus = useApiMutation({
    mutationFn: (input: { participantId: string; status: 'active' | 'excluded' }) =>
      api.assessment
        .setParticipantStatus({
          params: { batchId, participantId: input.participantId },
          payload: { status: input.status },
        })
        .pipe(Effect.map((answer) => ({ ...answer, status: input.status }))),
    onMutate: () => setFailure(null),
    onSuccess: (result: { status: 'active' | 'excluded' }) => {
      setExcluding(null)
      toast.success((result.status === 'excluded' ? m.toast_excluded : m.toast_restored)())
      void invalidate()
    },
    onError,
  })

  return {
    failure,
    startAdding: () => setAdding(true),
    startImport: () => setImporting(true),
    /** takes somebody off, once that is confirmed, or puts them back */
    turn: ({ id, displayName, status }: Pick<RosterRowDto, 'id' | 'displayName' | 'status'>) =>
      status === 'excluded'
        ? setStatus.mutate({ participantId: id, status: 'active' })
        : setExcluding({ id, name: displayName }),
    standingDialog: (
      <ConfirmDialog
        open={excluding !== null}
        title={m.roster_excludeTitle({ name: excluding?.name ?? '' })}
        description={m.roster_excludeBody()}
        confirmLabel={m.roster_exclude()}
        cancelLabel={commonMessages.action_cancel()}
        pending={setStatus.isPending}
        tone="destructive"
        onConfirm={() =>
          excluding && setStatus.mutate({ participantId: excluding.id, status: 'excluded' })
        }
        onCancel={() => setExcluding(null)}
      />
    ),
    admissionDialogs: (
      <>
        <AddPeopleDialog
          batchId={batchId}
          open={adding}
          pending={addPeople.isPending}
          outcome={added}
          onAdd={(userIds) => addPeople.mutate(userIds)}
          onReview={review}
          onClose={closeAdding}
        />
        <ImportDialog
          batchId={batchId}
          open={importing}
          pending={importPeople.isPending}
          outcome={imported}
          onImport={(selection) => importPeople.mutate(selection)}
          onReview={review}
          onClose={closeImporting}
        />
        <UnreachableDialog
          batchId={batchId}
          open={unreachableOpen}
          onClose={() => setUnreachableOpen(false)}
          onOpenPerson={(participantId) => {
            setUnreachableOpen(false)
            onOpen(participantId)
          }}
        />
      </>
    ),
  }
}
