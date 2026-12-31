import { useMemo } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQueries, useQuery } from '@qualy/web-runtime/query'
import { readPolicy } from '../../../review/policy.ts'
import { assessmentApi } from '../../api.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { Draft } from '../editor/draft/shape.ts'
import { levelsAsked } from '../editor/draft/writing.ts'
import type { StageDraft } from '../editor/draft/shape.ts'
import type { VacantStep } from '../paper/dto.ts'
import { stepKey } from '../paper/dues.ts'
import type { PaperWork } from '../paper/use-paper.ts'

// Whether the steps of a question have somebody to take them: the units in
// which nobody has the role a step asks for, and the people a way finds
// nowhere. The round says it of every question in use at once; of one that is
// not, or of steps that are being changed, it is asked by itself.

export interface Staffing {
  /** the units nobody takes a step in; null where there are none, or nobody knows yet */
  readonly vacantAt: (stage: StageDraft) => VacantStep | null
  /** how many people a way finds nowhere, and the kinds of unit it asks for */
  readonly stranded: Readonly<Record<'normal' | 'escalation', Stranded | null>>
}

export interface Stranded {
  readonly people: number
  readonly levels: readonly string[]
}

const PER_PAGE = '10'

/** a level and the roles that are asked there, however the roles are ordered */
const coverageKeyOf = (stage: StageDraft): string | null =>
  stage.kind === 'roleAt' && stage.nodeTypeId !== '' && stage.roleIds.length > 0
    ? `${stage.nodeTypeId}|${[...stage.roleIds].sort().join(',')}`
    : null

/** the same asked once, however many steps ask it */
const coverageRequestsOf = (batchId: string, stages: readonly StageDraft[]) => [
  ...new Map(
    stages.flatMap((stage) => {
      const key = coverageKeyOf(stage)
      return key === null || stage.kind !== 'roleAt'
        ? []
        : [
            [
              key,
              {
                key,
                input: {
                  params: { batchId },
                  query: { nodeTypeId: stage.nodeTypeId, roleIds: [...stage.roleIds].sort() },
                },
              },
            ] as const,
          ]
    }),
  ).values(),
]

const sameLevels = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((level) => b.includes(level))

/** the kinds of unit a way of a question in use asks for, as it is saved */
const savedLevels = (item: ItemDto | null, chain: 'normal' | 'escalation'): readonly string[] => [
  ...new Set(
    readPolicy(item?.currentRevision?.reviewPolicy)[chain].flatMap(({ selector }) =>
      selector.kind === 'roleAt' ? [selector.nodeTypeId] : [],
    ),
  ),
]

export const useStaffing = (
  work: Pick<PaperWork, 'batchId' | 'vacancies' | 'alerts' | 'closed'>,
  item: ItemDto | null,
  draft: Draft,
): Staffing => {
  const { batchId, vacancies, alerts, closed } = work
  const query = useApiQuery(assessmentApi)
  const known = useMemo(
    () =>
      new Map(
        vacancies?.steps.map((step) => [stepKey(step.nodeTypeId, step.roleIds), step] as const),
      ),
    [vacancies],
  )
  const stages = draft.mode === 'review' ? draft.stages : []
  const asked =
    closed || vacancies === undefined
      ? []
      : coverageRequestsOf(batchId, stages).filter(({ key }) => !known.has(key))
  const answers = useQueries({
    queries: asked.map(({ input }) => ({
      ...query.assessment.reviewCoverage.queryOptions(input),
      staleTime: 60_000,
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
    const nodes = answers[asked.findIndex((one) => one.key === key)]?.data?.nodes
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
  // one question's two ways are asked about apart: whoever can hand something in may still not contest it
  const levels = {
    normal: closed ? null : levelsAsked(draft, 'normal'),
    escalation: closed ? null : levelsAsked(draft, 'escalation'),
  }
  const inUse = item?.status === 'active'
  const told = (chain: 'normal' | 'escalation'): Stranded | null | undefined => {
    const wanted = levels[chain]
    if (wanted === null) return null
    if (!inUse || alerts === undefined || !sameLevels(savedLevels(item, chain), wanted))
      return undefined
    const route = alerts.unreachable.routes.find(
      (one) => one.itemId === item.id && one.route === chain,
    )
    return route === undefined ? null : { people: route.participants, levels: wanted }
  }
  const [normal, escalation] = [told('normal'), told('escalation')]
  const reach = (chain: 'normal' | 'escalation', wanted: boolean) => ({
    ...query.assessment.listUnreachableParticipants.queryOptions({
      params: { batchId },
      query: { nodeTypeIds: [...(levels[chain] ?? [])], page: '1', limit: PER_PAGE },
    }),
    // one in use is answered for by the round, as soon as that is here
    enabled: wanted && !(inUse && alerts === undefined),
    staleTime: 60_000,
    retry: false as const,
  })
  const first = useQuery(reach('normal', normal === undefined))
  const again = useQuery(reach('escalation', escalation === undefined))
  const counted = (chain: 'normal' | 'escalation', total: number | undefined): Stranded | null =>
    total === undefined || total === 0 ? null : { people: total, levels: levels[chain] ?? [] }
  return {
    vacantAt,
    stranded: {
      normal: normal === undefined ? counted('normal', first.data?.total) : normal,
      escalation: escalation === undefined ? counted('escalation', again.data?.total) : escalation,
    },
  }
}
