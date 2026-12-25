import type { ReviewDto } from '../dto.ts'
import { stagePlace } from '../stage-words.ts'

// Where a claim stands on its way, in the words of its route.

type Stage = ReviewDto['chain']['normal'][number]
type Listed = (items: readonly string[]) => string

const routeOf = ({ chain }: ReviewDto): readonly Stage[] =>
  chain.route === 'normal' ? chain.normal : chain.escalation

/** a step's own name, or who holds it where */
export const stageWord = (stage: Stage, listed: Listed): string =>
  stage.label ?? stagePlace(stage, listed)

/** the step it stands at */
export const standingAt = (review: ReviewDto): Stage | undefined =>
  routeOf(review).find((stage) => stage.id === review.chain.stageId)

/** the step an approval hands it to; none where an approval settles it */
export const stepAfter = (review: ReviewDto): Stage | undefined => {
  const here = standingAt(review)
  return here === undefined
    ? undefined
    : routeOf(review).find((stage) => stage.index > here.index && stage.skipped === null)
}

/** the steps somebody will judge it at once it is handed on */
export const recheckSteps = (review: ReviewDto): readonly Stage[] =>
  review.chain.escalation.filter((stage) => stage.skipped === null)

/** a round that looks again at what was decided: at the participant's wish, or the office's */
export const revisitOf = (review: ReviewDto): 'appeal' | 'reopen' | null =>
  review.events.some((event) => event.kind === 'appealed')
    ? 'appeal'
    : review.events.some((event) => event.kind === 'reopened')
      ? 'reopen'
      : null

/** the steps behind it and all there are, an escalated round's two routes one after the other */
export const courseOf = (review: ReviewDto): { readonly done: number; readonly total: number } => {
  const judged = new Set(
    review.events
      .filter((event) =>
        ['approved', 'opinion-approved', 'opinion-rejected', 'escalated'].includes(event.kind),
      )
      .map((event) => event.at),
  )
  const live = (stages: readonly Stage[]) => stages.filter((stage) => stage.skipped === null)
  const { chain } = review
  const ahead = live(routeOf(review)).filter(
    (stage) => stage.index > (standingAt(review)?.index ?? 0),
  ).length
  const settled = review.state === 'completed'
  return {
    done: judged.size,
    total: judged.size + (settled ? 0 : 1) + ahead || chain.normal.length,
  }
}
