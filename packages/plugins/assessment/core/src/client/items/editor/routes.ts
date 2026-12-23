import type { ItemDto } from '../../entry/model.ts'
import type { ItemOptions } from '../options.ts'
import type { StageDraft } from '../StageSheet.tsx'
import { nextStageId, stageIssuesOf, stagesOf } from './model.ts'

// The ways through review the round's questions already have.
//
// A round has far fewer of them than it has questions: most go the same way,
// a few go another. So a question is not made to have its two routes written
// out step by step when one just like it stands two rows up. Two questions go
// the same way when their steps ask the same people in the same order under
// the same names, on both routes; what the steps are known by inside each
// question is that question's own affair and is never compared or carried
// over.

/** both routes of a question, as other questions of the round have them too */
export interface RouteInUse {
  /** what the two routes come to, which is what makes two questions' the same */
  readonly key: string
  readonly stages: readonly StageDraft[]
  /** the questions that go this way, in the round's own order */
  readonly questions: readonly { readonly id: string; readonly title: string }[]
}

const stepKey = (stage: StageDraft) => [
  stage.chain,
  stage.label.trim(),
  stage.kind,
  ...(stage.kind === 'roleAt' ? [stage.nodeTypeId, ...stage.roleIds.toSorted()] : [stage.roleId]),
  // the ordinary route has no panels, whatever an old question says (§32.66)
  stage.chain === 'escalation' && stage.participation === 'all' ? 'all' : 'any',
]

const chainOf = (stages: readonly StageDraft[], chain: StageDraft['chain']) =>
  stages.filter((one) => one.chain === chain)

/** what one route comes to, apart from what its steps are known by */
export const chainKeyOf = (stages: readonly StageDraft[], chain: StageDraft['chain']): string =>
  JSON.stringify(chainOf(stages, chain).map(stepKey))

/** what the two routes come to together */
export const routeKeyOf = (stages: readonly StageDraft[]): string =>
  JSON.stringify([chainKeyOf(stages, 'normal'), chainKeyOf(stages, 'escalation')])

/**
 * The same steps, as steps of another question.
 *
 * What a step is known by belongs to the question it is part of, so none is
 * carried over - but a step that question already had stays the one it was:
 * taking over a route that begins the same way changes only what differs.
 */
export const ownSteps = (
  stages: readonly StageDraft[],
  had: readonly StageDraft[] = [],
): StageDraft[] => {
  const kept = [...had]
  return stages.map((stage) => {
    const said = JSON.stringify(stepKey(stage))
    const at = kept.findIndex((one) => JSON.stringify(stepKey(one)) === said)
    const [same] = at < 0 ? [] : kept.splice(at, 1)
    return { ...stage, key: same?.key ?? nextStageId() }
  })
}

/** the steps as far as they can still be taken: a role that is gone reviews nothing */
const standing = (stages: readonly StageDraft[], options: ItemOptions): readonly StageDraft[] => {
  const known = new Set(options.roles.map((role) => role.id))
  return stages.map((stage) =>
    stage.roleIds.every((id) => known.has(id))
      ? stage
      : { ...stage, roleIds: stage.roleIds.filter((id) => known.has(id)) },
  )
}

const countsHere = (item: ItemDto) => item.status !== 'voided' && item.itemType !== 'constant'

/**
 * The routes in use, those most questions go by first.
 *
 * A withdrawn question says nothing about how the round reviews, and a route
 * with a step that asks nobody any more is one to be mended where it is, not
 * one to be spread.
 */
export const routesInUse = (
  items: readonly ItemDto[],
  options: ItemOptions,
): readonly RouteInUse[] => {
  const found = new Map<
    string,
    { stages: readonly StageDraft[]; questions: { id: string; title: string }[] }
  >()
  for (const item of items) {
    if (!countsHere(item)) continue
    const stages = standing(stagesOf(item.currentRevision?.reviewPolicy, options), options)
    if (chainOf(stages, 'normal').length === 0) continue
    if (stages.some((stage) => stageIssuesOf(stage, options).length > 0)) continue
    const key = routeKeyOf(stages)
    const said = found.get(key)
    const question = { id: item.id, title: item.title }
    if (said === undefined) found.set(key, { stages, questions: [question] })
    else said.questions.push(question)
  }
  return [...found]
    .map(([key, one]) => ({ key, ...one }))
    .toSorted((a, b) => b.questions.length - a.questions.length)
}

/** how many of the questions behind these routes go the same way on one of the two */
export const alikeOn = (
  chain: StageDraft['chain'],
  stages: readonly StageDraft[],
  routes: readonly RouteInUse[],
): number => {
  if (chainOf(stages, chain).length === 0) return 0
  const here = chainKeyOf(stages, chain)
  return routes
    .filter((one) => chainKeyOf(one.stages, chain) === here)
    .reduce((sum, one) => sum + one.questions.length, 0)
}

/**
 * The routes a new question starts with: the way most of its section's
 * questions go, or most of the round's where the section has none to say.
 * Nothing where no question of the round is reviewed yet.
 */
export const usualRoute = (
  items: readonly ItemDto[],
  groupId: string,
  options: ItemOptions,
): StageDraft[] => {
  const usual =
    routesInUse(
      items.filter((item) => item.scoreGroupId === groupId),
      options,
    )[0] ?? routesInUse(items, options)[0]
  return usual === undefined ? [] : ownSteps(usual.stages)
}
