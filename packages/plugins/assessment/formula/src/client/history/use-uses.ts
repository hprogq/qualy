import { numberedPages, useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { formulaApi } from '../api.ts'

/** the questions scored by a formula, or by one publication of it */
export const useUses = (functionId: string, versionNo: number | null) => {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const run = useRunApi()
  const params = { functionId }
  const of = versionNo === null ? {} : { versionNo: String(versionNo) }
  return useInfiniteQuery({
    queryKey: [...query.assessmentFormula.listFormulaUses.key({ params, query: of }), 'pages'],
    ...numberedPages,
    queryFn: ({ pageParam }) =>
      run(
        api.assessmentFormula.listFormulaUses({
          params,
          query: { ...of, page: String(pageParam) },
        }),
      ),
  })
}
