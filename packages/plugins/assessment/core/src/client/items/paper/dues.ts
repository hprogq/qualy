import { readPolicy } from '../../../review/policy.ts'
import { type ItemDto, opensTo } from '../../entry/model.ts'
import type { AlertsDto, VacanciesDto, VacantStep } from './dto.ts'

// What of the questions of a round waits for somebody to see to it. A unit
// nobody reviews in is no fault of any one question it touches, so it is said
// once for all of them, by what the units lack and how many questions wait.

export type Due =
  /** units in which nobody has the role a step asks for */
  | {
      readonly kind: 'vacant'
      readonly key: string
      readonly step: VacantStep
      readonly questions: number
    }
  /** people a route finds nowhere, who cannot hand anything in, or not contest it */
  | {
      readonly kind: 'stranded'
      readonly key: string
      readonly route: 'normal' | 'escalation'
      readonly people: number
      readonly questions: number
    }
  /** claims that are out for review and nobody is there to look at */
  | {
      readonly kind: 'waiting'
      readonly key: string
      readonly claims: number
      readonly units: number
    }

/** which step it is, by the level it stands at and whom it asks for there */
export const stepKey = (nodeTypeId: string | null, roleIds: readonly string[]): string =>
  `${nodeTypeId ?? ''}|${roleIds.toSorted().join(',')}`

/** the steps a question in use is judged at, by that */
const stepsOf = (item: ItemDto): ReadonlySet<string> => {
  const { normal, escalation } = readPolicy(item.currentRevision?.reviewPolicy)
  // nobody files, so nothing walks the ordinary route
  return new Set(
    [...(opensTo(item, 'participant') ? normal : []), ...escalation].map(({ selector }) =>
      selector.kind === 'roleAt'
        ? stepKey(selector.nodeTypeId, selector.roleIds)
        : stepKey(null, [selector.roleId]),
    ),
  )
}

export const duesOf = (
  items: readonly ItemDto[],
  vacancies: VacanciesDto | undefined,
  alerts: AlertsDto | undefined,
): readonly Due[] => {
  const inUse = items.filter(({ status }) => status === 'active').map(stepsOf)
  const vacant = (vacancies?.steps ?? []).flatMap((step): Due[] => {
    const key = stepKey(step.nodeTypeId, step.roleIds)
    return step.vacant.length === 0
      ? []
      : [{ kind: 'vacant', key, step, questions: inUse.filter((steps) => steps.has(key)).length }]
  })
  const { cannotSubmit = 0, cannotAppeal = 0, routes = [] } = alerts?.unreachable ?? {}
  const stranded = (
    [
      ['normal', cannotSubmit],
      ['escalation', cannotAppeal],
    ] as const
  ).flatMap(([route, people]): Due[] =>
    people === 0
      ? []
      : [
          {
            kind: 'stranded',
            key: route,
            route,
            people,
            questions: routes.filter((one) => one.route === route).length,
          },
        ],
  )
  const { waiting = 0, units = 0, groupTotal = 0 } = alerts?.blocked ?? {}
  return [
    ...vacant,
    ...stranded,
    ...(groupTotal > 0
      ? [{ kind: 'waiting' as const, key: 'waiting', claims: waiting, units }]
      : []),
  ]
}
