import { numberedPages, useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { formulaApi } from '../api.ts'

/** the versions of a formula somebody offers, the newest first */
export const useTemplateVersions = (versionId: string) => {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const run = useRunApi()
  const params = { versionId }
  return useInfiniteQuery({
    queryKey: [
      ...query.assessmentFormula.listFormulaTemplateVersions.key({ params, query: {} }),
      'pages',
    ],
    ...numberedPages,
    queryFn: ({ pageParam }) =>
      run(
        api.assessmentFormula.listFormulaTemplateVersions({
          params,
          query: { page: String(pageParam) },
        }),
      ),
  })
}

/** what this reader started from it, the newest first */
export const useTemplateCopies = (versionId: string) => {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const run = useRunApi()
  const params = { versionId }
  return useInfiniteQuery({
    queryKey: [
      ...query.assessmentFormula.listFormulaTemplateCopies.key({ params, query: {} }),
      'pages',
    ],
    ...numberedPages,
    queryFn: ({ pageParam }) =>
      run(
        api.assessmentFormula.listFormulaTemplateCopies({
          params,
          query: { page: String(pageParam) },
        }),
      ),
  })
}
