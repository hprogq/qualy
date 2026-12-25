import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Effect } from 'effect'
import { assertNever, type UseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery, useLeaveGuard } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../api.ts'
import type { BatchDto } from '../phase/model.ts'
import { type Basics, basicsOf, basicsPayload, editedFields, savable } from './basics.ts'
import * as m from '#messages'

// What stands on the settings page and is not saved yet.
//
// Only what was changed is held, over whatever the round says now: somebody
// else renaming it meanwhile is seen at once, and is not written back by a
// save that was about the note.

export function useBasics(batch: BatchDto, editable: boolean) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const [changed, setChanged] = useState<Partial<Basics>>({})
  const [refused, setRefused] = useState<string | null>(null)
  const saved = useMemo(() => basicsOf(batch), [batch])
  const shown: Basics = { ...saved, ...changed }
  const edits = editable ? editedFields(saved, shown) : []
  const ready = savable(shown)

  const said = (
    error: UseCaseApiFailure<Effect.Error<ReturnType<typeof api.assessment.updateBatch>>>,
  ) => {
    switch (error._tag) {
      case 'ASSESSMENT_BATCH_NOT_FOUND':
        return m.error_batchNotFound()
      case 'ASSESSMENT_BATCH_READ_ONLY':
        return m.error_batchReadOnly()
      case 'ASSESSMENT_BATCH_REFERENCE_INVALID':
        return m.error_batchReferenceInvalid()
      case 'ASSESSMENT_MATERIAL_RANGE_INVALID':
        return error.entries.length > 0
          ? m.error_materialRangeClaims({ count: error.entries.length })
          : m.error_materialRangeItems({ count: error.items.length })
      default:
        return assertNever(error)
    }
  }

  const save = useApiMutation({
    mutationFn: () =>
      api.assessment.updateBatch({
        params: { batchId: batch.id },
        payload: basicsPayload(edits, shown),
      }),
    onMutate: () => setRefused(null),
    onSuccess: async (answer) => {
      queryClient.setQueryData(
        query.assessment.getBatch.key({ params: { batchId: batch.id } }),
        answer,
      )
      setChanged({})
      toast.success(m.toast_batchSaved())
      await queryClient.invalidateQueries({ queryKey: query.assessment.key() })
    },
    onError: (error) => setRefused(said(error)),
  })

  const { bypass } = useLeaveGuard({
    when: edits.length > 0,
    ...(ready
      ? {
          onSave: async () => {
            try {
              await save.mutateAsync()
              return true
            } catch {
              // why is on the page, where the reader is left to read it
              return false
            }
          },
        }
      : {}),
  })

  return {
    saved,
    shown,
    edits,
    ready,
    refused,
    saving: save.isPending,
    put: (change: Partial<Basics>) => {
      setRefused(null)
      setChanged((held) => ({ ...held, ...change }))
    },
    drop: () => {
      setRefused(null)
      setChanged({})
    },
    save: () => save.mutate(),
    /** a move the page decides on itself, which nobody is asked about */
    bypass,
  }
}

export type BasicsDraft = ReturnType<typeof useBasics>
