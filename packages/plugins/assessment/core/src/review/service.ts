import { type ActMethods, makeActMethods } from './acts.ts'
import { type AdvisedMethods, makeAdvisedMethods } from './advised.ts'
import { type ContestMethods, makeContestMethods } from './contest.ts'
import { type DecisionMethods, makeDecisionMethods } from './decision.ts'
import type { ReviewDeps } from './deps.ts'
import { makeReviewDetail } from './detail.ts'
import { makeOpeningMethods, type OpeningMethods } from './opening.ts'
import { makeOtherMethods, type OtherMethods } from './others.ts'
import { makeQueueMethods, type QueueMethods } from './queue.ts'
import { makeReviewStanding } from './standing.ts'
import { makeSupplementMethods, type SupplementMethods } from './supplement.ts'

// The single review stage, worked: a queue that is answered rather than
// assigned, a detail that shows exactly what was judged, and a decision
// that closes the round exactly once.
//
// Who may act is never decided here - it is the one SQL definition in
// ./reviewers-db.ts, the same fragment submit's arrival check asked. This module adds
// what only act-time knows: is judging open in this batch this minute, and
// is the round still open at all.

export interface ReviewMethods
  extends
    QueueMethods,
    ActMethods,
    AdvisedMethods,
    OpeningMethods,
    DecisionMethods,
    ContestMethods,
    OtherMethods,
    SupplementMethods {}

export const makeReviewMethods = (deps: ReviewDeps): ReviewMethods => {
  const detail = makeReviewDetail(deps)
  const standing = makeReviewStanding(deps)
  const others = makeOtherMethods(deps, standing)
  return {
    ...makeQueueMethods(deps),
    ...makeActMethods(deps),
    ...makeAdvisedMethods(deps, standing, others),
    ...makeOpeningMethods(deps, detail, standing),
    ...others,
    ...makeDecisionMethods(deps, detail, standing),
    ...makeContestMethods(deps, detail),
    ...makeSupplementMethods(deps, detail, standing),
  }
}
