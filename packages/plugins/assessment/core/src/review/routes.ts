import { readPolicy, type PolicyStage, type ReviewPolicy } from './policy.ts'

// The ways through review the round's questions already have.
//
// A round has far fewer of them than it has questions: most go the same way,
// a few go another. So a question is not made to have its two routes written
// out step by step when one just like it stands two rows up. Two questions go
// the same way when their steps ask the same people in the same order under
// the same names, on both routes; what the steps are known by inside each
// question is that question's own affair and is never compared or carried
// over.
//
// Pure, and read on both sides: the form offers these to whoever fills it in,
// and a question set up any other way starts with the same one.

export type Route = keyof ReviewPolicy

/** the roles and the kinds of unit a step may still name */
export interface Askable {
  readonly roles: readonly { readonly id: string }[]
  readonly orgTypes: readonly { readonly id: string }[]
}

/** as much of a question as says how it is reviewed */
export interface ReviewedQuestion {
  readonly id: string
  readonly title: string
  readonly itemType: string
  readonly status: string
  readonly scoreGroupId: string
  readonly currentRevision: { readonly reviewPolicy: unknown } | null
}

/** both routes of a question, as other questions of the round have them too */
export interface RouteInUse {
  /** what the two routes come to, which is what makes two questions' the same */
  readonly key: string
  readonly policy: ReviewPolicy
  /** the questions that go this way, in the round's own order */
  readonly questions: readonly { readonly id: string; readonly title: string }[]
}

const stepKey = (route: Route, { label = '', selector, quorum }: PolicyStage) => [
  label.trim(),
  selector.kind,
  ...(selector.kind === 'roleAt'
    ? [selector.nodeTypeId, ...selector.roleIds.toSorted()]
    : [selector.roleId]),
  // the ordinary route has no panels, whatever an old question says (§32.66)
  route === 'escalation' && quorum.type === 'all' ? 'all' : 'any',
]

const keyOf = (route: Route, stage: PolicyStage): string => JSON.stringify(stepKey(route, stage))

/** what one route comes to, apart from what its steps are known by */
export const chainKeyOf = (policy: ReviewPolicy, route: Route): string =>
  JSON.stringify(policy[route].map((stage) => stepKey(route, stage)))

/** what the two routes come to together */
export const routeKeyOf = (policy: ReviewPolicy): string =>
  JSON.stringify([chainKeyOf(policy, 'normal'), chainKeyOf(policy, 'escalation')])

const both = (
  policy: ReviewPolicy,
  each: (stages: readonly PolicyStage[], route: Route) => readonly PolicyStage[],
): ReviewPolicy => ({
  normal: each(policy.normal, 'normal'),
  escalation: each(policy.escalation, 'escalation'),
})

/**
 * The same steps, as steps of another question.
 *
 * What a step is known by belongs to the question it is part of, so none is
 * carried over - but a step that question already had stays the one it was:
 * taking over a route that begins the same way changes only what differs.
 * `named` gives a new step the name it goes by there.
 */
export const ownSteps = (
  policy: ReviewPolicy,
  had: ReviewPolicy,
  named: (stage: PolicyStage, route: Route, at: number) => string,
): ReviewPolicy =>
  both(policy, (stages, route) => {
    const kept = had[route].map((stage) => ({ id: stage.id, key: keyOf(route, stage) }))
    return stages.map((stage, at) => {
      const said = keyOf(route, stage)
      const held = kept.findIndex(({ key }) => key === said)
      const [same] = held < 0 ? [] : kept.splice(held, 1)
      return { ...stage, id: same?.id ?? named(stage, route, at) }
    })
  })

/** the steps as far as they can still be taken: a role that is gone reviews nothing */
const standing = (policy: ReviewPolicy, { roles }: Askable): ReviewPolicy => {
  const known = new Set(roles.map((role) => role.id))
  return both(policy, (stages) =>
    stages.map((stage) =>
      stage.selector.kind === 'roleAt' && !stage.selector.roleIds.every((id) => known.has(id))
        ? {
            ...stage,
            selector: {
              ...stage.selector,
              roleIds: stage.selector.roleIds.filter((id) => known.has(id)),
            },
          }
        : stage,
    ),
  )
}

/** whether a step has a name and somebody to ask */
const settled = ({ label = '', selector }: PolicyStage, { roles, orgTypes }: Askable): boolean =>
  label.trim() !== '' &&
  (selector.kind === 'roleAt'
    ? orgTypes.some((one) => one.id === selector.nodeTypeId) && selector.roleIds.length > 0
    : roles.some((one) => one.id === selector.roleId))

const countsHere = (item: ReviewedQuestion) =>
  item.status !== 'voided' && item.itemType !== 'constant'

/**
 * The routes in use, those most questions go by first.
 *
 * A withdrawn question says nothing about how the round reviews, and a route
 * with a step that asks nobody any more is one to be mended where it is, not
 * one to be spread.
 */
export const routesInUse = (
  items: readonly ReviewedQuestion[],
  askable: Askable,
): readonly RouteInUse[] => {
  const found = new Map<
    string,
    { policy: ReviewPolicy; questions: { id: string; title: string }[] }
  >()
  for (const item of items) {
    if (!countsHere(item)) continue
    const policy = standing(readPolicy(item.currentRevision?.reviewPolicy), askable)
    // what only staff record is not reviewed, and may still be contested
    if (policy.normal.length + policy.escalation.length === 0) continue
    if (![...policy.normal, ...policy.escalation].every((stage) => settled(stage, askable)))
      continue
    const key = routeKeyOf(policy)
    const said = found.get(key)
    const question = { id: item.id, title: item.title }
    if (said === undefined) found.set(key, { policy, questions: [question] })
    else said.questions.push(question)
  }
  return [...found]
    .map(([key, one]) => ({ key, ...one }))
    .toSorted((a, b) => b.questions.length - a.questions.length)
}

/**
 * The routes a new question starts with: the way most of its section's
 * questions go, or most of the round's where the section has none to say.
 * None where no question of the round is reviewed yet.
 */
export const usualRoute = (
  items: readonly ReviewedQuestion[],
  groupId: string,
  askable: Askable,
): RouteInUse | undefined => {
  // one that reviews nothing says nothing about how claims are reviewed
  const reviewing = (of: readonly ReviewedQuestion[]) =>
    routesInUse(of, askable).find(({ policy }) => policy.normal.length > 0)
  return reviewing(items.filter((item) => item.scoreGroupId === groupId)) ?? reviewing(items)
}
