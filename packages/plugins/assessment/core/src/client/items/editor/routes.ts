import {
  chainKeyOf,
  ownSteps as ownStepsOf,
  routeKeyOf as keyOf,
  routesInUse as inUse,
  usualRoute as usual,
  type RouteInUse as StoredRoute,
} from '../../../review/routes.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { ItemOptions } from '../options.ts'
import type { StageDraft } from '../StageSheet.tsx'
import { nextStageId } from './draft/shape.ts'
import { policyFrom } from './draft/writing.ts'
import { stagesFrom } from './draft/reading.ts'

// The round's own ways through review, with their steps as the pen holds
// them. Which there are and which one is usual is the review's to say.

/** both routes of a question, as other questions of the round have them too */
export interface RouteInUse extends Pick<StoredRoute, 'key' | 'questions'> {
  readonly stages: readonly StageDraft[]
}

/** what the two routes come to together */
export const routeKeyOf = (stages: readonly StageDraft[]): string => keyOf(policyFrom(stages))

/** the same steps, as steps of the question that takes them over */
export const ownSteps = (
  stages: readonly StageDraft[],
  had: readonly StageDraft[],
  options: ItemOptions,
): StageDraft[] => stagesFrom(ownStepsOf(policyFrom(stages), policyFrom(had), nextStageId), options)

export const routesInUse = (
  items: readonly ItemDto[],
  options: ItemOptions,
): readonly RouteInUse[] =>
  inUse(items, options).map(({ key, policy, questions }) => ({
    key,
    questions,
    stages: stagesFrom(policy, options),
  }))

/** how many of the questions behind these routes go the same way on one of the two */
export const alikeOn = (
  chain: StageDraft['chain'],
  stages: readonly StageDraft[],
  routes: readonly RouteInUse[],
): number => {
  const mine = policyFrom(stages)
  if (mine[chain].length === 0) return 0
  const here = chainKeyOf(mine, chain)
  return routes
    .filter((one) => chainKeyOf(policyFrom(one.stages), chain) === here)
    .reduce((sum, one) => sum + one.questions.length, 0)
}

/** the steps a new question starts with, none where the round has no usual way yet */
export const usualRoute = (
  items: readonly ItemDto[],
  groupId: string,
  options: ItemOptions,
): StageDraft[] => {
  const route = usual(items, groupId, options)
  return route === undefined ? [] : ownSteps(stagesFrom(route.policy, options), [], options)
}
