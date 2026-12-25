import { type QueryClient, type QueryKey, useQueryClient } from '@tanstack/react-query'
import { assertNever } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { assessmentApi } from '../api.ts'

// The marks on results their owner has not opened yet, taken off as they are
// read: one with its claim, or all of them at once.

/**
 * The owner has read one of their claims: opened its drawer or its form.
 *
 * Reading is not a business change, so the cached list is corrected in
 * place - everything else it says about what needs attention kept - and
 * nothing is announced. The mark goes the moment the claim opens: a read of
 * the list already on its way was asked before this one, so it is called off
 * rather than let bring the mark back, and asked again once the server has
 * heard. The round's front page marks the same results, and is corrected
 * with it.
 */
export function useMarkEntryRead(batchId: string) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const listKey = query.assessment.listMyEntries.key({ params: { batchId }, query: {} })
  const deskKey = query.assessment.getMyOverview.key({ params: { batchId } })
  return useApiMutation({
    mutationFn: (entryId: string) =>
      api.assessment.markMyEntryRead({ params: { batchId, entryId } }),
    onMutate: async (entryId: string) => {
      const interrupted = queryClient.isFetching({ queryKey: listKey }) > 0
      await queryClient.cancelQueries({ queryKey: listKey })
      queryClient.setQueryData(
        listKey,
        (old: { attention: { unreadEntryIds: readonly string[] } } | undefined) =>
          old === undefined
            ? old
            : {
                ...old,
                attention: {
                  ...old.attention,
                  unreadEntryIds: old.attention.unreadEntryIds.filter((id) => id !== entryId),
                },
              },
      )
      readOnDesk(queryClient, deskKey, (id) => id !== entryId)
      return { interrupted }
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_NOT_FOUND':
        case 'ASSESSMENT_PARTICIPANT_NOT_FOUND':
          void queryClient.invalidateQueries({ queryKey: query.assessment.key() })
          return
        default:
          assertNever(error)
      }
    },
    onSettled: (_result, _error, _entryId, context) => {
      if (context?.interrupted === true) {
        void queryClient.invalidateQueries({ queryKey: listKey })
      }
    },
  })
}

/** the results the front page marks as unread, with those left out that have been read since */
const readOnDesk = (
  queryClient: QueryClient,
  deskKey: QueryKey,
  unread: (entryId: string) => boolean,
) =>
  queryClient.setQueryData(
    deskKey,
    (old: { participant: { unreadEntryIds: readonly string[] } | null } | undefined) =>
      old?.participant == null
        ? old
        : {
            ...old,
            participant: {
              ...old.participant,
              unreadEntryIds: old.participant.unreadEntryIds.filter(unread),
            },
          },
  )

/** every result there is by now marked as read at once, without opening one claim after another */
export function useMarkEntriesRead(batchId: string) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const deskKey = query.assessment.getMyOverview.key({ params: { batchId } })
  return useApiMutation({
    mutationFn: () => api.assessment.markMyEntriesRead({ params: { batchId } }),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: deskKey })
      readOnDesk(queryClient, deskKey, () => false)
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_NOT_FOUND':
        case 'ASSESSMENT_PARTICIPANT_NOT_FOUND':
          void queryClient.invalidateQueries({ queryKey: query.assessment.key() })
          return
        default:
          assertNever(error)
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: deskKey })
      void queryClient.invalidateQueries({
        queryKey: query.assessment.listMyEntries.key({ params: { batchId }, query: {} }),
      })
    },
  })
}
