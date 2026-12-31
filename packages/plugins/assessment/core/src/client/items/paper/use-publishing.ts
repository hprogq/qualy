import { useState } from 'react'
import { isUseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import type { BatchReadOnly } from '../../../errors.ts'
import { assessmentApi } from '../../api.ts'
import { type PublishFailure, whyNotPublished } from '../editor/refusals.ts'
import * as m from '#messages'

// Several questions put to use, one after another in the order the paper reads
// and each on its own merits: one that cannot be does not hold up the others,
// and stays where it is with why.

export const usePublishing = (onChanged: () => Promise<unknown>) => {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  /** which of them is under way, counted from one */
  const [at, setAt] = useState(0)
  const [refused, setRefused] = useState<ReadonlyMap<string, string>>(() => new Map())
  const publish = useApiMutation<number, BatchReadOnly, readonly string[]>({
    // answers how many went through; what stops all of them - no connection, a
    // round closed meanwhile - ends the run instead
    mutationFn: async (itemIds) => {
      let done = 0
      for (const [index, itemId] of itemIds.entries()) {
        setAt(index + 1)
        try {
          await run(
            api.assessment.setItemStatus({ params: { itemId }, payload: { status: 'active' } }),
          )
          done += 1
        } catch (error) {
          const failure = error as PublishFailure
          if (!isUseCaseApiFailure(failure) || failure._tag === 'ASSESSMENT_BATCH_READ_ONLY')
            throw error
          setRefused((was) => new Map(was).set(itemId, whyNotPublished(failure)))
        }
      }
      return done
    },
    onMutate: () => setRefused(new Map()),
    onSuccess: (done, asked) => {
      if (done === asked.length) toast.success(m.items_publishedCount({ count: done }))
      else if (done === 0) toast.error(m.items_publishRefused({ count: asked.length }))
      else toast.message(m.items_publishRefusedSome({ done, count: asked.length - done }))
    },
    onError: () => toast.error(m.error_batchReadOnly()),
    onSettled: () => void onChanged(),
  })
  return {
    publish: publish.mutate,
    running: publish.isPending,
    /** how far the run has come, and out of how many */
    at,
    of: publish.variables?.length ?? 0,
    /** why each of the last run that is still here is still here */
    refused,
  }
}
