import { useMemo } from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import { useLocale } from '@qualy/web-i18n'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useSettled } from '@qualy/ui/use-settled'
import { assessmentApi } from '../api.ts'
import type { ItemDto } from '../entry/model.ts'
import type { Contract, Draft } from './editor/draft/shape.ts'
import { asksContract, contractRead, ownContract } from './editor/reads.ts'
import * as m from '#messages'

export type ContractState =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'refused' }
  | { kind: 'unavailable' }
  | { kind: 'ready' }

/**
 * What the arithmetic of a question takes. A table says that itself, and only
 * the server can say it of a formula.
 *
 * It is asked for a beat after the typing stops: the form only decides which
 * fields may feed a parameter, and asked again on every letter the parameters
 * would be made anew under the hand that types.
 */
export const useContract = (batchId: string, draft: Draft, item: ItemDto | null) => {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const locale = useLocale()
  const ask = contractRead(batchId, draft, item, locale)
  const asked = useSettled(ask.form, 500)
  const read = useQuery({
    queryKey: ask.keyOf(asked),
    queryFn: () =>
      run(api.assessment.previewScoring({ params: { batchId }, payload: ask.payload })),
    enabled: asksContract(draft),
    placeholderData: keepPreviousData,
  })
  const unnamed = m.items_conditionUnnamed()
  const here = useMemo(() => ownContract(draft.scoring, unnamed), [draft.scoring, unnamed])
  const { scoring } = draft
  const configured = scoring.method !== 'calculated' || scoring.configured
  const contract = here ?? (configured ? ((read.data as Contract | undefined) ?? null) : null)
  const failed = here === null && read.isError
  const state: ContractState =
    scoring.method !== 'calculated' || !scoring.configured
      ? { kind: 'idle' }
      : here !== null
        ? { kind: 'ready' }
        : read.isError
          ? {
              kind:
                (read.error as { _tag?: string } | null)?._tag === 'ASSESSMENT_ITEM_CONFIG_INVALID'
                  ? 'refused'
                  : 'unavailable',
            }
          : read.isSuccess
            ? { kind: 'ready' }
            : { kind: 'pending' }
  return {
    contract,
    state,
    failed,
    configured,
    /** it is of the arithmetic as it is set now, and not of the one before that is still shown */
    exact: here !== null || (read.isSuccess && !read.isPlaceholderData),
  }
}
