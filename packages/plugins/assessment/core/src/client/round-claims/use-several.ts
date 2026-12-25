import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import type { ApiError, ApiResult } from '@qualy/web-runtime/api'
import type { ResponseWithin } from '../../review/terms.ts'
import { assessmentApi } from '../api.ts'
import { inParts } from '../in-parts.ts'

/** as many claims as one request acts on; more of them go out a part at a time */
const AT_ONCE = 200

type ActedOn = ApiResult<typeof assessmentApi, 'assessment', 'returnClaims'>['results'][number]

interface Asked {
  readonly kind: 'return' | 'reopen'
  readonly entryIds: readonly string[]
  readonly reason: string
  readonly within?: ResponseWithin
}

type Refusal =
  | ApiError<typeof assessmentApi, 'assessment', 'returnClaims'>
  | ApiError<typeof assessmentApi, 'assessment', 'reopenClaims'>

/**
 * The same act on several claims, each done or refused by itself. Told for
 * all of them together, whatever stopped it on the way.
 */
export const useSeveral = (batchId: string, onSettled: () => void) => {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  return useApiMutation<
    { readonly results: readonly ActedOn[]; readonly stopped: unknown },
    Refusal,
    Asked
  >({
    mutationFn: async ({ kind, entryIds, reason, within }) => {
      const { done, stopped } = await inParts(entryIds, AT_ONCE, (some) =>
        run(
          kind === 'return'
            ? api.assessment.returnClaims({
                params: { batchId },
                payload: { entryIds: some, reason, ...(within === undefined ? {} : { within }) },
              })
            : api.assessment.reopenClaims({
                params: { batchId },
                payload: { entryIds: some, reason },
              }),
        ),
      )
      return { results: done.flatMap(({ results }) => results), stopped }
    },
    // the form it was sent from says why, beside the words it was sent with
    onError: () => {},
    onSettled,
  })
}
