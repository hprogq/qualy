import { Effect } from 'effect'
import { standingPlace } from '../../entry/participant-db.ts'
import { advanceReviewInstance, insertReviewEvent } from '../../entry/round-db.ts'
import { ReviewConflict } from '../../errors.ts'
import { nextAfter, stageArrival } from '../chain.ts'
import { completeInstance } from '../db.ts'
import { refuse } from '../deps.ts'
import { wordEnds } from '../words.ts'
import type { DecisionActs } from './acts.ts'
import type { Determining, proving } from './determination.ts'
import type { DecisionSite } from './site.ts'

// A word said by the one judge a step answers to.

export const decideAlone = (
  { tenantId, instanceId, action, row, policy, here }: DecisionSite,
  { determined }: Determining,
  prove: ReturnType<typeof proving>,
  { say, settle, concludeClaim, climb }: DecisionActs,
) =>
  Effect.gen(function* () {
    // a single judge answers for this step
    if (wordEnds(policy, here, action)) {
      // a determination about to become a fact is proven first; a
      // word that ends the round without one proves nothing
      if (determined !== null) yield* prove('terminal', determined.values)
      // first writer wins; everyone else is told the round has closed
      const won = yield* completeInstance({
        tenantId,
        instanceId,
        outcome: action === 'approve' ? 'approved' : 'rejected',
      })
      if (!won) return yield* new ReviewConflict()
      const eventId = yield* say(action === 'approve' ? 'approved' : 'rejected')
      const recognitionId =
        determined === null ? undefined : yield* settle(determined.values, eventId)
      yield* concludeClaim(action === 'approve' ? 'approved' : 'rejected', recognitionId)
      return
    }

    if (action === 'approve' && here.route === 'normal') {
      // the ordinary route's onward step: this level has confirmed,
      // the next one is owed the same look
      const next = nextAfter(policy, here)
      if (next === null) return yield* refuse(action, 'chain-ends-here')
      const place = yield* standingPlace(tenantId, next)
      if (place === null) return yield* refuse(action, 'chain-ends-here')
      const arrived = yield* stageArrival({
        tenantId,
        batchId: row.batchId,
        stage: next,
        subjectUserId: row.subjectUserId,
        actorId: row.actorId,
      })
      // the arrival check, at every stage a round enters (§14): a
      // stage with nobody in it is written down as blocked, which the
      // patrol owns and heals - it is never the participant's problem
      const moved = yield* advanceReviewInstance({
        tenantId,
        instanceId,
        fromRoute: here.route,
        fromStageId: here.id,
        toRoute: next.route,
        toStageId: next.id,
        roleIds: next.roleIds,
        nodeId: place.nodeId,
        nodePath: place.nodePath,
        state: arrived.state,
        blockedReason: arrived.blockedReason,
      })
      if (!moved) return yield* new ReviewConflict()
      yield* say('approved')
      if (arrived.state === 'blocked') {
        yield* insertReviewEvent({
          tenantId,
          reviewInstanceId: instanceId,
          kind: 'assignee-not-found',
          actorId: null,
          route: next.route,
          stageId: next.id,
        })
      }
      return
    }

    // The climbing words. The word goes on the record first, then
    // the route is walked: the walker's independence rule reads the
    // trail, and the very act being taken must already count -
    // whoever escalates or gives an opinion here is done with this
    // round. An approving opinion carries the determination it
    // would make, which is where the next step starts from.
    yield* say(
      action === 'escalate'
        ? 'escalated'
        : action === 'approve'
          ? 'opinion-approved'
          : 'opinion-rejected',
    )
    yield* climb(here.route === 'normal' ? 0 : here.index + 1)
  })
