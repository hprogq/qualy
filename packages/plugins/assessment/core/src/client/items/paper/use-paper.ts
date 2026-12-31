import { useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import { owesAdministration } from '../../batch/admin-alert-reads.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { BatchDto } from '../../phase/model.ts'
import { useCompositions } from '../compositions.ts'
import type { TreeGroup } from '../paper.ts'
import type { GroupsDto } from './dto.ts'
import { duesOf } from './dues.ts'
import { paperTreeOf } from './tree.ts'

// Everything the pages of a round's questions read, once for all of them: the
// paper itself, how each question stands beside what it says, and what waits
// for somebody to see to it.

const NO_GROUPS: readonly TreeGroup[] = []
const NO_ITEMS: readonly ItemDto[] = []

export const usePaper = (batch: BatchDto) => {
  const batchId = batch.id
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const params = { batchId }
  // what a round that is over still lacks nobody can see to any more
  const owes = owesAdministration(batch)

  const listed = query.assessment.listItems.queryOptions({ params })
  const paper = query.assessment.listScoreGroups.queryOptions({ params })
  const groupsRead = useQuery(paper)
  const itemsRead = useQuery(listed)
  const optionsRead = useQuery(query.assessment.itemOptions.queryOptions({ params }))
  const standingRead = useQuery(query.assessment.getQuestionsStanding.queryOptions({ params }))
  const vacancies = useQuery({
    ...query.assessment.listVacancies.queryOptions({ params }),
    enabled: owes,
  })
  const alerts = useQuery({
    ...query.assessment.reviewAlerts.queryOptions({ params, query: {} }),
    enabled: owes,
    refetchInterval: 60_000,
  })
  const compositions = useCompositions()
  const { unsaved } = compositions

  const groups: readonly TreeGroup[] = groupsRead.data?.groups ?? NO_GROUPS
  const items = (itemsRead.data?.items ?? NO_ITEMS) as readonly ItemDto[]
  const tree = useMemo(() => paperTreeOf(groups, items, unsaved), [groups, items, unsaved])
  const standing = useMemo(
    () => new Map(standingRead.data?.items.map((one) => [one.itemId, one])),
    [standingRead.data],
  )
  const dues = useMemo(
    () => duesOf(items, vacancies.data, alerts.data),
    [items, vacancies.data, alerts.data],
  )
  /** a question as it was just saved: the paper has it before it is read again */
  const put = useCallback(
    (now: ItemDto) =>
      queryClient.setQueryData(listed.queryKey, (was) => {
        if (was === undefined) return was
        const known = was.items.some(({ id }) => id === now.id)
        return {
          ...was,
          items: known
            ? was.items.map((one) => (one.id === now.id ? now : one))
            : [...was.items, now],
        } as typeof was
      }),
    [queryClient, listed.queryKey],
  )
  /** and the groups as they were just saved */
  const putGroups = useCallback(
    (now: Pick<GroupsDto, 'groups' | 'version'>) =>
      queryClient.setQueryData(paper.queryKey, (was) => was && { ...was, ...now }),
    [queryClient, paper.queryKey],
  )
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: query.assessment.key() }),
    [queryClient, query],
  )
  // The paper, its questions and what a question may be set to are one reading
  // as far as the reader is concerned: none of the pages stands without them.
  const reads = [groupsRead, itemsRead, optionsRead]
  const pending = reads.some((read) => read.isPending)
  const failed = reads.find((read) => read.isError)?.error ?? null
  return {
    batch,
    batchId,
    /** it is read here and changed nowhere */
    closed: batch.status === 'archived',
    running: batch.status === 'active',
    groups,
    items,
    options: optionsRead.data,
    version: groupsRead.data?.version ?? 0,
    tree,
    standing,
    alerts: alerts.data,
    vacancies: vacancies.data,
    dues,
    compositions,
    listedKey: listed.queryKey,
    put,
    putGroups,
    refresh,
    pending,
    failed,
    retrying: reads.some((read) => read.isFetching),
    retry: () => {
      for (const read of reads) if (read.isError) void read.refetch()
    },
  }
}

export type PaperWork = ReturnType<typeof usePaper>
