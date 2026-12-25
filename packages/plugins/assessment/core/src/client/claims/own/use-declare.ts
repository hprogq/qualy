import type { Effect } from 'effect'
import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../../api.ts'
import type { ItemDto } from '../../entry/model.ts'
import { useOwnFailure } from '../../entry/own-acts.ts'
import type { OwnClaims } from './use-own-claims.ts'
import * as m from '#messages'

/**
 * A declaration filed in its one press: created and handed in in the same
 * breath. No form opens - there is nothing in it to fill - and the toast says
 * what the press came to.
 */
export function useDeclare(own: OwnClaims) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const sayFailure = useOwnFailure({
    items: own.items,
    entries: own.claims.map((claim) => claim.entry),
    materialRange: own.batch.materialRange,
  })
  return useApiMutation<
    Effect.Success<ReturnType<typeof api.assessment.setEntryStatus>>['entry'],
    | Effect.Error<ReturnType<typeof api.assessment.createEntry>>
    | Effect.Error<ReturnType<typeof api.assessment.setEntryStatus>>,
    ItemDto
  >({
    mutationFn: async (item) => {
      if (own.participantId === null) throw new Error('roster not loaded')
      // it has no fields, but what it is worth and who reviews it are still
      // the question's: the press names the version it saw
      const seen = item.currentRevision?.id
      const created = await run(
        api.assessment.createEntry({
          payload: {
            itemId: item.id,
            participantId: own.participantId,
            payload: {},
            ...(seen === undefined ? {} : { expectedItemRevisionId: seen }),
          },
        }),
      )
      const sent = await run(
        api.assessment.setEntryStatus({
          params: { entryId: created.entry.id },
          payload: {
            status: 'in_review',
            ...(seen === undefined ? {} : { expectedItemRevisionId: seen }),
          },
        }),
      )
      return sent.entry
    },
    onSuccess: (entry) => {
      toast.success(
        (entry.status === 'approved' ? m.entry_declaredCounted : m.entry_declaredFiled)(),
      )
    },
    onError: (error, item) => toast.error(sayFailure(error, item.id)),
    // a draft may exist though handing it in failed
    onSettled: own.refresh,
  })
}
