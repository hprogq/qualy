import {
  readPolicy,
  routesInUse,
  usualRoute,
  type ItemFrame,
  type PolicyStage,
  type ReviewPolicy,
} from '@qualy/plugin-assessment/plugin'
import type { Say } from './compose.ts'
import type { Review, Step } from './language.ts'

// Who reviews a question, out of the words for it: the way the round usually
// goes, the way another question goes, or steps by the names of roles and
// units. A step is never guessed: a name the round does not have is said
// back, with the ones it does have.

type Round = Pick<ItemFrame, 'items' | 'roles' | 'orgTypes'>

/** a step that has not been given a name to be known by yet */
const stageFrom =
  ({ roles, orgTypes }: Round, say: Say) =>
  ({ name, role, at, all }: Step): PolicyStage | undefined => {
    const asked = roles.find((one) => one.name.trim() === role)
    const unit = at === undefined ? undefined : orgTypes.find((one) => one.name.trim() === at)
    if (!asked) say('no-such-role', { role, roles: roles.map((one) => one.name) })
    if (at !== undefined && !unit)
      say('no-such-unit', { at, units: orgTypes.map((one) => one.name) })
    if (!asked || (at !== undefined && !unit)) return undefined
    return {
      id: '',
      label: name,
      selector: unit
        ? { kind: 'roleAt', nodeTypeId: unit.id, roleIds: [asked.id] }
        : { kind: 'nearestRole', roleId: asked.id },
      quorum: { type: all ? 'all' : 'any' },
    }
  }

/** where a question starts from when nothing is said about who reviews it */
export const usualReview = (
  round: Round,
  groupId: string,
  /** what staff record is only ever reviewed when it is disputed */
  disputed: boolean,
): ReviewPolicy | undefined =>
  usualRoute(
    disputed
      ? round.items.filter(
          (item) => readPolicy(item.currentRevision?.reviewPolicy).escalation.length > 0,
        )
      : round.items,
    groupId,
    round,
  )?.policy

/**
 * The two routes these words come to. Steps on one route leave the other as
 * it is in `from`, which is what the question has now or would start with.
 */
export const reviewFrom = (
  review: Review,
  round: Round,
  from: ReviewPolicy | undefined,
  say: Say,
): ReviewPolicy | 'none' | undefined => {
  const { like, none, steps, escalation } = review
  const written = steps !== undefined || escalation !== undefined
  if ([like !== undefined, none === true, written].filter(Boolean).length !== 1) {
    say('one-way-of-review')
    return undefined
  }
  if (none) return 'none'
  if (like !== undefined) {
    const id = like.toLowerCase()
    const same = routesInUse(round.items, round).find(({ questions }) =>
      questions.some((question) => question.id === id),
    )
    // a way that asks somebody who is gone is mended where it is, not copied
    if (!same) say('no-such-review', { like })
    return same?.policy
  }
  const stage = stageFrom(round, say)
  const said = (given: readonly Step[]) => given.flatMap((step) => stage(step) ?? [])
  return {
    normal: steps ? said(steps) : (from?.normal ?? []),
    escalation: escalation ? said(escalation) : steps && !from ? [] : (from?.escalation ?? []),
  }
}
