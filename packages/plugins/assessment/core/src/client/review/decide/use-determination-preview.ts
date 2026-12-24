import { useEffect, useMemo, useState } from 'react'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'

// Asks what a determination comes to as it is being set.

/** how long the typing has to rest before the arithmetic is asked */
const PREVIEW_SETTLE_MS = 400

export type PreviewState =
  | { readonly kind: 'incomplete' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'refused'; readonly reason: string }
  | {
      readonly kind: 'issues'
      readonly issues: readonly { readonly recognitionId: string; readonly reason: string }[]
    }
  | { readonly kind: 'amount'; readonly amount: string }

/**
 * The decision path's judgement of the values as they stand, asked a beat
 * after the last keystroke.
 *
 * Nothing is asked while a field is still empty: the screen already says
 * what is missing, and the arithmetic has nothing to add. Keyed by the
 * values themselves, so stepping back to an answer already asked about
 * costs no round trip.
 */
export function useDeterminationPreview(
  instanceId: string,
  values: Record<string, unknown> | null,
): PreviewState {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const key = values === null ? null : JSON.stringify(values)
  const [settledKey, setSettledKey] = useState(key)
  useEffect(() => {
    const timer = setTimeout(() => setSettledKey(key), PREVIEW_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [key])
  const settled = useMemo(
    () => (settledKey === null ? null : (JSON.parse(settledKey) as Record<string, unknown>)),
    [settledKey],
  )
  // the endpoint is reached only from inside the query: a screen with no
  // determination to preview never asks, and never needs the door to exist
  const asked = useQuery({
    queryKey: ['assessment', 'previewDetermination', instanceId, settledKey],
    queryFn: () =>
      run(
        api.assessment.previewDetermination({
          params: { instanceId },
          payload: { values: settled ?? {} },
        }),
      ),
    enabled: settled !== null,
    staleTime: 60_000,
    retry: false,
  })
  if (values === null) return { kind: 'incomplete' }
  if (settledKey !== key || asked.isPending) return { kind: 'checking' }
  if (asked.isError || asked.data === undefined) return { kind: 'unavailable' }
  if (asked.data.refusal !== null) return { kind: 'refused', reason: asked.data.refusal }
  if (asked.data.issues.length > 0) return { kind: 'issues', issues: asked.data.issues }
  if (asked.data.amount !== null) return { kind: 'amount', amount: asked.data.amount }
  return { kind: 'unavailable' }
}
