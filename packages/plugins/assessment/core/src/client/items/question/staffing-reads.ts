import { readPolicy } from '../../../review/policy.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { Draft, StageDraft } from '../editor/draft/shape.ts'
import { levelsAsked } from '../editor/draft/writing.ts'
import type { AlertsDto, VacanciesDto, VacantStep } from '../paper/dto.ts'
import { stepKey } from '../paper/dues.ts'

// What has to be asked about the steps of a question besides what the round
// says of every question in use at once: of one that is not in use, or of
// steps that are being changed. The page asks it, and the server before it.

export type Chain = 'normal' | 'escalation'

export interface Stranded {
  readonly people: number
  readonly levels: readonly string[]
}

/** what the round says already, as far as it is here */
export interface StaffingKnown {
  readonly batchId: string
  readonly vacancies: VacanciesDto | undefined
  readonly alerts: AlertsDto | undefined
  /** the round is over, and nobody is waited for */
  readonly closed: boolean
}

const PER_PAGE = '10'

/** a level and the roles that are asked there, however the roles are ordered */
export const coverageKeyOf = (stage: StageDraft): string | null =>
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
const savedLevels = (item: ItemDto | null, chain: Chain): readonly string[] => [
  ...new Set(
    readPolicy(item?.currentRevision?.reviewPolicy)[chain].flatMap(({ selector }) =>
      selector.kind === 'roleAt' ? [selector.nodeTypeId] : [],
    ),
  ),
]

/** whom a way finds nowhere, as far as the round says it, and what is asked where it does not */
const reachOf = (
  { batchId, alerts, closed }: StaffingKnown,
  item: ItemDto | null,
  draft: Draft,
  chain: Chain,
) => {
  // one question's two ways are asked about apart: whoever can hand something in may still not contest it
  const levels = closed ? null : levelsAsked(draft, chain)
  const inUse = item?.status === 'active'
  const input = {
    params: { batchId },
    query: { nodeTypeIds: [...(levels ?? [])], page: '1', limit: PER_PAGE },
  }
  if (levels === null) return { levels: [], told: null, input, asks: false }
  if (inUse && alerts !== undefined && sameLevels(savedLevels(item, chain), levels)) {
    const route = alerts.unreachable.routes.find(
      (one) => one.itemId === item.id && one.route === chain,
    )
    const told: Stranded | null =
      route === undefined ? null : { people: route.participants, levels }
    return { levels, told, input, asks: false }
  }
  // one in use is answered for by the round, as soon as that is here
  return { levels, told: undefined, input, asks: !(inUse && alerts === undefined) }
}

export const staffingReads = (round: StaffingKnown, item: ItemDto | null, draft: Draft) => {
  const { batchId, vacancies, closed } = round
  const known: ReadonlyMap<string, VacantStep> = new Map(
    vacancies?.steps.map((step) => [stepKey(step.nodeTypeId, step.roleIds), step] as const),
  )
  const stages = draft.mode === 'review' ? draft.stages : []
  return {
    /** the steps the round says who lacks for */
    known,
    coverage:
      closed || vacancies === undefined
        ? []
        : coverageRequestsOf(batchId, stages).filter(({ key }) => !known.has(key)),
    normal: reachOf(round, item, draft, 'normal'),
    escalation: reachOf(round, item, draft, 'escalation'),
  }
}
