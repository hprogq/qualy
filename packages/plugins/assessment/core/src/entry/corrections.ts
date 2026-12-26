import { Clock, Effect, Result } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { type Conclusion, conclusionsOf } from '../review/conclusion.ts'
import { responseRuleNow } from '../review/deadline.ts'
import { responseChoices } from '../review/terms.ts'
import { participantIdsWithin } from '../roster/db.ts'
import { ownerWorkFactsOf } from './attention-db.ts'
import type { ActionAvailability, EntryDeps } from './deps.ts'
import { questionFactsOf, takesRefiling } from './question-facts.ts'

// What a member of staff may put right about claims that are not theirs:
// hand one back to its owner, have a conclusion looked at again, or determine
// it anew. Decided for however many claims a screen shows at once, through
// the same doors the acts themselves pass.
//
// Discovery only: every act asks all of it again on its way in. Whoever holds
// none of it, or is reading a claim of their own, is offered nothing - not a
// key that cannot be pressed.

export interface Corrections {
  /** handing the claim back to its owner to revise, which the roster's administrator may */
  readonly returnForRevision: ActionAvailability
  readonly reopen: ActionAvailability
  readonly redetermine: ActionAvailability
}

/** a claim, as far as deciding what may be done about it goes */
export interface CorrectedClaim {
  readonly id: string
  readonly itemId: string
  readonly status: string
  readonly source: string
  readonly participant: {
    readonly id: string
    readonly userId: string
    readonly status: string
  }
  /** a round of its review is under way */
  readonly running: boolean
}

const HIDDEN: ActionAvailability = { state: 'hidden', reason: null }
/** nothing may be put right, or nobody is asking */
export const NOTHING_OFFERED: Corrections = {
  returnForRevision: HIDDEN,
  reopen: HIDDEN,
  redetermine: HIDDEN,
}
const OPEN: ActionAvailability = { state: 'available', reason: null }
const REOPEN = 'assessment.review.reopen'
const REDETERMINE = 'assessment.entry.redetermine'
const blocked = (reason: string): ActionAvailability => ({ state: 'blocked', reason })

export const makeCorrections = (
  deps: Pick<EntryDeps, 'authorizeSeveral' | 'requireRosterReach' | 'stageAnswers' | 'itemTypes'>,
) =>
  Effect.fnUntraced(function* (
    tenantId: string,
    batch: { readonly id: string; readonly status: string },
    claims: readonly CorrectedClaim[],
    as: Principal,
  ) {
    // a round that is over is put right by nobody, and a claim of one's own
    // by somebody else
    const others =
      batch.status === 'archived'
        ? []
        : claims.filter(({ participant }) => participant.userId !== as.userId)
    const people = [...new Set(others.map(({ participant }) => participant.id))]
    const answer =
      people.length === 0
        ? null
        : yield* deps
            .authorizeSeveral(as, [REOPEN, REDETERMINE], batch.id)
            .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)))
    /** the authority and the phase, and whom the authority reaches; null without the authority */
    const door = (permissionCode: string) =>
      Effect.gen(function* () {
        const decision = answer?.(permissionCode)
        if (decision === undefined) return null
        if (!decision.allowed && decision.layer === 'authority') return null
        const reach = { userId: as.userId, permissionCode }
        const within = yield* participantIdsWithin(tenantId, batch.id, people, reach)
        return { decision, within: new Set(within) }
      })
    const reopen = yield* door(REOPEN)
    const redetermine = yield* door(REDETERMINE)
    // Handing a claim back is running the round: the roster's own door, with
    // no phase in it. An approved one goes back only while its owner could
    // take it up again, which is the question the hand-back itself asks.
    const administers =
      batch.status !== 'archived' &&
      Result.isSuccess(yield* Effect.result(deps.requireRosterReach(as, tenantId, batch.id)))
    // a round that sets deadlines hands a claim back with time to put it
    // right, which answers for the phase - while there is any to give
    const rule = administers ? yield* responseRuleNow(tenantId, batch.id) : null
    const givesTime =
      rule !== null && responseChoices(rule, yield* Clock.currentTimeMillis).days.length > 0
    const passed = administers ? claims.filter(({ status }) => status === 'approved') : []
    const work = yield* ownerWorkFactsOf(tenantId, batch.id, [
      ...new Set(passed.map(({ itemId }) => itemId)),
    ])
    const stage =
      passed.length > 0 && !givesTime ? yield* deps.stageAnswers(tenantId, batch.id) : null
    const refilable = ({ itemId, participant }: CorrectedClaim): boolean => {
      const question = work.get(itemId)
      if (question === undefined || !takesRefiling(question, deps.itemTypes)) return false
      if (participant.status !== 'active') return false
      if (givesTime || stage === null) return givesTime
      const ctx = { itemId, participantId: participant.id }
      return (
        stage('assessment.entry.edit', ctx).allowed && stage('assessment.entry.submit', ctx).allowed
      )
    }
    const conclusions =
      reopen === null
        ? new Map<string, Conclusion>()
        : yield* conclusionsOf(
            tenantId,
            others.map(({ id }) => id),
          )
    const questions =
      reopen === null && redetermine === null
        ? null
        : yield* questionFactsOf(tenantId, [...new Set(others.map(({ itemId }) => itemId))])
    return new Map(
      claims.map((claim): readonly [string, Corrections] => {
        const own = claim.participant.userId === as.userId
        const question = questions?.get(claim.itemId)
        const decided = claim.status === 'approved' || claim.status === 'rejected'
        const filed = claim.source !== 'record' && claim.source !== 'import'
        const reached = (held: typeof reopen) =>
          !own && held !== null && held.within.has(claim.participant.id) ? held : null
        const again = reached(reopen)
        const anew = reached(redetermine)
        return [
          claim.id,
          {
            // back to its owner: a filing under review whatever the phase, or
            // an approved one only while its owner could take it up again
            returnForRevision:
              !administers ||
              !filed ||
              (claim.status !== 'in_review' && claim.status !== 'approved')
                ? HIDDEN
                : rule !== null && !givesTime
                  ? blocked('no-time-to-answer')
                  : claim.status === 'approved' && !refilable(claim)
                    ? blocked('owner-cannot-refile')
                    : OPEN,
            // the escalation route again: a conclusion to contest, no round
            // already running, and a route to walk
            reopen:
              again === null || !conclusions.has(claim.id)
                ? HIDDEN
                : claim.running
                  ? blocked('review-already-open')
                  : question?.active !== true
                    ? blocked('item-not-active')
                    : !question.appealRoute
                      ? blocked('no-appeal-route')
                      : claim.participant.status !== 'active'
                        ? blocked('participant-not-active')
                        : !again.decision.allowed
                          ? blocked(again.decision.reason)
                          : OPEN,
            // a new result for any decided claim; a round still running is
            // ended with it, which the screen says before it is pressed
            redetermine:
              anew === null || !decided
                ? HIDDEN
                : question?.active !== true
                  ? blocked('item-not-active')
                  : !anew.decision.allowed
                    ? blocked(anew.decision.reason)
                    : OPEN,
          },
        ]
      }),
    )
  })
