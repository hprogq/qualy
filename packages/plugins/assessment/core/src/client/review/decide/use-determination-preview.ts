import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useSettled } from '@qualy/ui/use-settled'
import type { ApiResult } from '@qualy/web-runtime/api'
import { assessmentApi } from '../../api.ts'
import { askedKey, previewKey } from './opening.ts'
import { type LocalPreview, useLocalRule } from './use-local-rule.ts'

// What a determination comes to, as it is being set.

/** how long the typing has to rest before the server is asked */
const PREVIEW_SETTLE_MS = 250
/** an answer that takes longer than this says that it is being worked out */
const SOON_MS = 200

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

type Said = ApiResult<typeof assessmentApi, 'assessment', 'previewDetermination'>

/** the amount some values came to, where they were asked about before; nothing is asked for it */
export const useKnownAmount = (
  instanceId: string,
  values: Record<string, unknown> | null,
): string | null => {
  const known = useQueryClient().getQueryData<Said>(
    previewKey(instanceId, values === null ? null : askedKey(values)),
  )
  return known?.amount ?? null
}

const stateOf = ({ refusal, issues, amount }: Said): PreviewState =>
  refusal !== null
    ? { kind: 'refused', reason: refusal }
    : issues.length > 0
      ? { kind: 'issues', issues }
      : amount !== null
        ? { kind: 'amount', amount }
        : { kind: 'unavailable' }

/**
 * The page works it out by itself, as the key goes down. The server is asked
 * for the values the claim opens on, which it usually sent along already, and
 * for whatever this page cannot do: a calculator with no half here, a browser
 * that will not run a program, or one that did not come to an end.
 *
 * Nothing is asked while a field is still empty: the screen already says what
 * is missing. An answer that is only a moment away leaves the one before it
 * standing, rather than flashing that it is being worked out.
 */
export function useDeterminationPreview(
  instanceId: string,
  values: Record<string, unknown> | null,
  /** whether the reader can change them at all */
  adjustable: boolean,
): PreviewState {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const asked = values === null ? null : askedKey(values)
  const [opening] = useState(asked)
  const ask = useLocalRule(instanceId, adjustable)
  const [here, setHere] = useState<{
    readonly asked: string
    readonly said: LocalPreview | null
  } | null>(null)
  useEffect(() => {
    if (asked === null || ask == null) return
    let live = true
    const keep = (said: LocalPreview | null) => live && setHere({ asked, said })
    ask(JSON.parse(asked) as Record<string, unknown>).then(keep, () => keep(null))
    return () => {
      live = false
    }
  }, [ask, asked])
  const mine = here !== null && here.asked === asked ? here.said : undefined

  const rested = useSettled(asked, PREVIEW_SETTLE_MS)
  const server = useQuery({
    queryKey: previewKey(instanceId, asked),
    queryFn: () =>
      run(
        api.assessment.previewDetermination({
          params: { instanceId },
          payload: { values: JSON.parse(asked ?? '{}') as Record<string, unknown> },
        }),
      ),
    enabled:
      asked !== null && (asked === opening || (rested === asked && (ask == null || mine === null))),
    staleTime: 60_000,
    retry: false,
  })
  const answered: PreviewState | null =
    asked === null
      ? { kind: 'incomplete' }
      : mine != null
        ? mine
        : server.data !== undefined
          ? stateOf(server.data)
          : server.isError
            ? { kind: 'unavailable' }
            : null
  const last = useRef<PreviewState>({ kind: 'checking' })
  if (answered !== null) last.current = answered
  const [slow, setSlow] = useState<string | null>(null)
  const waits = answered === null
  useEffect(() => {
    if (!waits) return
    const timer = setTimeout(() => setSlow(asked), SOON_MS)
    return () => clearTimeout(timer)
  }, [waits, asked])
  return answered ?? (slow === asked ? { kind: 'checking' } : last.current)
}
