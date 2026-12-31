import { useApiQuery } from '@qualy/web-runtime'
import { useQueries, useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { Draft, StageDraft } from '../editor/draft/shape.ts'
import type { VacantStep } from '../paper/dto.ts'
import { stepKey } from '../paper/dues.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import { type Chain, coverageKeyOf, staffingReads, type Stranded } from './staffing-reads.ts'

// Whether the steps of a question have somebody to take them: the units in
// which nobody has the role a step asks for, and the people a way finds
// nowhere.

export interface Staffing {
  /** the units nobody takes a step in; null where there are none, or nobody knows yet */
  readonly vacantAt: (stage: StageDraft) => VacantStep | null
  /** how many people a way finds nowhere, and the kinds of unit it asks for */
  readonly stranded: Readonly<Record<Chain, Stranded | null>>
}

const FRESH = 60_000

export const useStaffing = (
  work: Pick<PaperWork, 'batchId' | 'vacancies' | 'alerts' | 'closed'>,
  item: ItemDto | null,
  draft: Draft,
): Staffing => {
  const query = useApiQuery(assessmentApi).assessment
  const { known, coverage, ...ways } = staffingReads(work, item, draft)
  const answers = useQueries({
    queries: coverage.map(({ input }) => ({
      ...query.reviewCoverage.queryOptions(input),
      staleTime: FRESH,
    })),
  })
  const vacantAt = (stage: StageDraft): VacantStep | null => {
    const key =
      stage.kind === 'roleAt'
        ? coverageKeyOf(stage)
        : stepKey(null, stage.roleId === '' ? [] : [stage.roleId])
    if (key === null || draft.mode !== 'review') return null
    const step = known.get(key)
    if (step !== undefined) return step.vacant.length === 0 ? null : step
    const nodes = answers[coverage.findIndex((one) => one.key === key)]?.data?.nodes
    const vacant = nodes?.filter(({ reviewers }) => reviewers === 0) ?? []
    return vacant.length === 0 || stage.kind !== 'roleAt'
      ? null
      : {
          nodeTypeId: stage.nodeTypeId,
          roleIds: stage.roleIds,
          units: nodes!.length,
          vacant: vacant.map(({ id, name, above, people }) => ({ id, name, above, people })),
        }
  }
  const reach = (chain: Chain) => ({
    ...query.listUnreachableParticipants.queryOptions(ways[chain].input),
    enabled: ways[chain].asks,
    staleTime: FRESH,
    retry: false as const,
  })
  const [first, again] = [useQuery(reach('normal')), useQuery(reach('escalation'))]
  const told = (chain: Chain, total: number | undefined): Stranded | null => {
    const { told: said, levels } = ways[chain]
    if (said !== undefined) return said
    return total === undefined || total === 0 ? null : { people: total, levels }
  }
  return {
    vacantAt,
    stranded: {
      normal: told('normal', first.data?.total),
      escalation: told('escalation', again.data?.total),
    },
  }
}
