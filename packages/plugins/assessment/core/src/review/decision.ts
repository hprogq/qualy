import { Effect } from 'effect'
import { type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { boundedCounter } from '@qualy/telemetry/metrics'
import {
  type BatchReadOnly,
  type DeterminationRefused,
  type EntryActionRefused,
  type EntryPayloadInvalid,
  ItemRevisionConflict,
  ReviewConflict,
  type ReviewNotFound,
  type ScoringUnavailable,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { settleWithProbe } from '../scoring/failure-boundary.ts'
import { isPanelStage } from './chain.ts'
import { instanceOf } from './db.ts'
import { actsOf } from './deciding/acts.ts'
import { decideAlone } from './deciding/alone.ts'
import { makeDetermining, proving } from './deciding/determination.ts'
import { type DeterminationPreviewing, makeDeterminationPreview } from './deciding/preview.ts'
import { type DecisionSite, makeDecisionSite } from './deciding/site.ts'
import { decideInSitting } from './deciding/sitting.ts'
import { makeWording } from './deciding/wording.ts'
import type { ReviewDeps } from './deps.ts'
import type { ReviewDetail } from './detail.ts'
import type { ReviewStanding } from './standing.ts'
import type { ReviewDecisionInput, ReviewDetailView } from './views.ts'

// Judging a round: what a determination would come to, and saying it.

/** review words that landed, by which word; the label space is the decision enum */
const reviewDecisionCount = boundedCounter('qualy.assessment.review.decision', {
  decision: ['approve', 'reject', 'escalate'],
})

export interface DecisionMethods extends DeterminationPreviewing {
  readonly decideReview: (
    tenantId: string,
    instanceId: string,
    input: ReviewDecisionInput,
    as: Principal,
  ) => Effect.Effect<
    ReviewDetailView,
    | ReviewNotFound
    | ReviewConflict
    | ItemRevisionConflict
    | BatchReadOnly
    | EntryActionRefused
    | EntryPayloadInvalid
    | DeterminationRefused
    | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
}

export const makeDecisionMethods = (
  deps: ReviewDeps,
  detail: ReviewDetail,
  standing: ReviewStanding,
): DecisionMethods => {
  const siteOf = makeDecisionSite(deps, standing)
  const wordingOf = makeWording(deps)
  const determiningOf = makeDetermining(deps, detail)

  /** the round as it now stands, for whoever moved it and whoever watches */
  const written = ({ tenantId, instanceId, row }: DecisionSite, inWords: boolean) =>
    Effect.gen(function* () {
      yield* announce(tenantId, row.batchId, [
        { kind: 'review-instance-changed' },
        { kind: 'review-inbox-changed' },
        { kind: 'entries-changed', subjectUserId: row.subjectUserId },
        { kind: 'result-changed', subjectUserId: row.subjectUserId },
      ])
      const after = (yield* instanceOf(tenantId, instanceId))!
      // it went on to somebody else, with something they are to look into
      const passedOn = after.state !== 'completed' && after.currentStageId !== row.currentStageId
      if (inWords && passedOn) {
        yield* deps.arrived({
          tenantId,
          batchId: row.batchId,
          entryId: row.entryId,
          subjectUserId: row.subjectUserId,
          instanceId,
          because: 'remarked',
        })
      }
      return yield* detail.assembleDetail(tenantId, after, {
        canDecide: false,
        resolveReviewers: false,
      })
    })

  const decideReview: DecisionMethods['decideReview'] = Effect.fn('Assessment.decideReview')(
    function* (tenantId, instanceId, input, as) {
      const runtime = yield* ScoringRuntimeCatalog
      // A word that would make a determination a fact is proven against the
      // question's arithmetic first, and the proof is made between two runs
      // of this transaction rather than inside one: the arithmetic may take
      // seconds, and a batch lock must not be held for it. The first run
      // stops where it would write the determination and says what to
      // prove; the second carries the proof, and writes only if every fact
      // the proof rested on still stands.
      const attempt = (proven: string | null) =>
        deps.withDb(
          transaction(
            Effect.gen(function* () {
              const site = yield* siteOf(tenantId, instanceId, input, as)
              const wording = yield* wordingOf(site, input)
              const determining = yield* determiningOf(site, input)
              const prove = proving(deps, site, determining, proven)
              const acts = actsOf(site, wording, determining.determined)
              yield* isPanelStage(site.here)
                ? decideInSitting(site, wording, determining, prove, acts)
                : decideAlone(site, determining, prove, acts)
              return yield* written(site, wording.comment !== null || wording.reason !== null)
            }),
          ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
        )
      const decided = settleWithProbe(runtime, attempt, (first, again) =>
        // the question moved under the round, or the round moved under the
        // judge: each is said in its own words
        again.revisionId !== first.revisionId
          ? new ItemRevisionConflict({ itemId: first.itemId, currentRevisionId: again.revisionId })
          : new ReviewConflict(),
      )
      // one count per decision that actually landed; refusals are not decisions
      return yield* decided.pipe(
        Effect.tap(() => reviewDecisionCount({ decision: input.decision })),
      )
    },
  )

  return { ...makeDeterminationPreview(deps, standing), decideReview }
}
