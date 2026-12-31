import { useApiQuery } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { formulaApi } from './api.ts'

type Bound = ApiResult<
  typeof formulaApi,
  'assessmentFormula',
  'listRoundFormulas'
>['questions'][number]
export type BoundFormula = Omit<Bound, 'itemId'>

/**
 * The published formula a question is scored by.
 *
 * What the questions of a round are saved with is one reading for all of them,
 * however many lines of a list ask for it. One that somebody has only just
 * chosen is among those that may be chosen.
 */
export const useBoundFormula = ({
  batchId,
  itemId,
  versionId,
}: {
  batchId: string
  itemId: string | null
  /** null for a question that is scored in another way, which asks nothing */
  versionId: string | null
}): { readonly found: BoundFormula | null; readonly asked: boolean } => {
  const query = useApiQuery(formulaApi)
  const params = { batchId }
  const round = useQuery({
    ...query.assessmentFormula.listRoundFormulas.queryOptions({ params }),
    enabled: versionId !== null,
  })
  const kept =
    versionId === null
      ? undefined
      : round.data?.questions.find((one) => one.versionId === versionId)
  const offers = useQuery({
    ...query.assessmentFormula.listFormulaBindingOptions.queryOptions({
      params,
      query: itemId === null ? {} : { itemId },
    }),
    enabled: versionId !== null && !round.isPending && kept === undefined,
  })
  if (versionId === null) return { found: null, asked: false }
  if (kept !== undefined) return { found: kept, asked: false }
  const { items = [], current = null } = offers.data ?? {}
  const offered = [...items, ...(current === null ? [] : [current])].find(
    (one) => one.versionId === versionId,
  )
  const newest = items
    .filter((one) => one.functionId === offered?.functionId)
    .toSorted((a, b) => b.versionNo - a.versionNo)[0]
  return {
    found:
      offered === undefined
        ? null
        : {
            ...offered,
            later: newest !== undefined && newest.versionNo > offered.versionNo ? newest : null,
          },
    asked: round.isPending || offers.isPending,
  }
}
