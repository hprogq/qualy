import {
  ownSteps as ownStepsOf,
  routeKeyOf as keyOf,
  routesInUse as inUse,
  type RouteInUse as StoredRoute,
} from '../../../review/routes.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { ItemOptions } from '../options.ts'
import type { StageDraft } from './draft/shape.ts'
import { nextStageId } from './draft/shape.ts'
import { policyFrom } from './draft/writing.ts'
import { stagesFrom } from './draft/reading.ts'

// The round's own ways through review, with their steps as the pen holds
// them. Which there are is the review's to say.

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
