import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocale } from '@qualy/web-i18n'
import { useApiQuery } from '@qualy/web-runtime'

import { assessmentApi } from '../api.ts'
import { type ItemDto } from '../entry/model.ts'
import { coverageRequestsOf } from './editor/coverage.ts'
import { areasOf } from './editor/draft/problem.ts'
import { draftOf, modeOf } from './editor/draft/reading.ts'
import type { Contract } from './editor/draft/shape.ts'
import type { ServerIssue } from './editor/draft/server-issues.ts'
import { outlineOf, standingProblems, type Outline } from './editor/problems.ts'
import { asksContract, checkRead, contractRead, ownContract } from './editor/reads.ts'
import { type ItemOptions } from './options.ts'

/**
 * What a saved question still wants, part by part, from what the page
 * already has in hand.
 *
 * The form says this itself as soon as it is drawn. The list beside it is
 * drawn at the same moment, though, and in the page's first html there is no
 * moment after: this is what stands there until the form speaks. Where the
 * page has not been told what the question's rule takes, only the parts are
 * known, and a part is never marked on a guess.
 */
export const useStandingOutline = ({
  batchId,
  item,
  groups,
  options,
}: {
  batchId: string
  item: ItemDto | null
  groups: readonly { id: string }[]
  options: ItemOptions | undefined
}): Outline => {
  const queryClient = useQueryClient()
  const query = useApiQuery(assessmentApi)
  const locale = useLocale()
  return useMemo(() => {
    const parts = areasOf(modeOf(item)).map((area) => ({ area, tone: 'ok' as const }))
    if (item === null || options === undefined) return parts
    const draft = draftOf(item, groups, options)
    let contract: Contract | null = ownContract(draft.scoring)
    if (asksContract(draft)) {
      const read = contractRead(batchId, draft, item, locale)
      contract = queryClient.getQueryData<Contract>(read.keyOf(read.form)) ?? null
      if (contract === null) return parts
    }
    const check = checkRead(batchId, draft, item, contract, locale)
    const issues =
      queryClient.getQueryData<{ issues: readonly ServerIssue[] }>(check.keyOf(check.saying))
        ?.issues ?? []
    const coverage = new Map(
      coverageRequestsOf(batchId, draft.stages).map(({ key, input }) => [
        key,
        queryClient.getQueryData<{ nodes: readonly { reviewers: number }[] }>(
          query.assessment.reviewCoverage.queryOptions(input).queryKey,
        )?.nodes,
      ]),
    )
    return outlineOf(
      draft.mode,
      standingProblems({
        draft,
        options,
        contract,
        contractRefused: false,
        issues,
        uncovered: (key) => coverage.get(key)?.filter((node) => node.reviewers === 0).length ?? 0,
        locale,
      }),
    )
  }, [batchId, item, groups, options, queryClient, query, locale])
}
