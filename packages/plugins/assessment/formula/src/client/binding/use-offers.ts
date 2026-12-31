import { useEffect, useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { cursorPages, useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { formulaApi } from '../api.ts'

// The formulas a question of this round may be scored by today, and the one
// it is scored by already however that stands: a version nobody may choose
// afresh is still what the question runs, and one that was taken off the list
// would turn "rename the question" into "choose again or lose it".

export interface OfferedVersion {
  readonly versionId: string
  readonly functionId: string
  readonly functionName: string
  readonly functionDescription: string | null
  readonly versionNo: number
  readonly releaseName: string
  readonly releaseNotes: string | null
  readonly publishedAt: string
  readonly parameters: NormalizedInputSchema
  /** it may be chosen by whoever is asking, and is not only the one that is there */
  readonly offered: boolean
}

export interface OfferedFormula {
  readonly functionId: string
  readonly name: string
  readonly description: string
  /** the newest first */
  readonly versions: readonly OfferedVersion[]
}

export const useOffers = ({
  batchId,
  itemId,
  enabled,
  all,
}: {
  batchId: string
  itemId: string | null
  enabled: boolean
  /** every page of them is wanted, and not only what the question goes by now */
  all: boolean
}) => {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const run = useRunApi()
  const request = { params: { batchId }, query: itemId === null ? {} : { itemId } }
  const read = useInfiniteQuery({
    queryKey: [...query.assessmentFormula.listFormulaBindingOptions.key(request), 'infinite'],
    queryFn: ({ pageParam }) =>
      run(
        api.assessmentFormula.listFormulaBindingOptions({
          ...request,
          query: { ...request.query, ...(pageParam === undefined ? {} : { cursor: pageParam }) },
        }),
      ),
    ...cursorPages,
    enabled,
  })
  const { hasNextPage, isFetching, isError, fetchNextPage } = read
  useEffect(() => {
    if (all && hasNextPage && !isFetching && !isError) void fetchNextPage()
  }, [all, hasNextPage, isFetching, isError, fetchNextPage])

  const versions = useMemo((): readonly OfferedVersion[] => {
    const pages = read.data?.pages ?? []
    const offered = pages.flatMap(({ items }) =>
      items.map((one): OfferedVersion => ({ ...one, offered: true })),
    )
    const current = pages[0]?.current ?? null
    return current === null || offered.some(({ versionId }) => versionId === current.versionId)
      ? offered
      : [{ ...current, offered: false }, ...offered]
  }, [read.data])
  // Known by what they are and not by what they are called: two formulas may
  // go by one name, and a version of the other would be chosen for this one.
  const formulas = useMemo((): readonly OfferedFormula[] => {
    const byId = new Map<string, OfferedVersion[]>()
    for (const version of versions) {
      byId.set(version.functionId, [...(byId.get(version.functionId) ?? []), version])
    }
    return [...byId].map(([functionId, own]) => {
      const sorted = own.toSorted((a, b) => b.versionNo - a.versionNo)
      const { functionName, functionDescription } = sorted[0]!
      return {
        functionId,
        name: functionName,
        description: functionDescription ?? '',
        versions: sorted,
      }
    })
  }, [versions])
  return { read, versions, formulas }
}
