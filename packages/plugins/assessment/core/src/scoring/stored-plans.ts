/**
 * Whether what is stored can still be scored, asked once, before the port
 * opens.
 */

import { Data, Effect } from 'effect'
import type {
  AggregatorDriver,
  CalculatorDefinition,
  CalculatorHostContext,
  CalculatorRuntimeError,
  FrozenCalculatorContract,
} from '../plugin.ts'
import { db } from '../server/db.ts'
import { frozenCalculatorOf } from './plan.ts'
import { readScoringPlan } from './read-plan.ts'

/** a stored plan depends on a driver this assembly no longer provides */
export class StoredScoringDriverMissing extends Data.TaggedError(
  'ASSESSMENT_STORED_SCORING_DRIVER_MISSING',
)<{
  readonly kind: string
  readonly ref: string
  readonly revisionId: string
}> {
  override get message() {
    return `item revision ${this.revisionId} depends on ${this.kind} "${this.ref}" which this assembly does not provide`
  }
}

/** a stored plan whose frozen runtime fact its calculator can no longer verify */
export class StoredScoringRuntimeInvalid extends Data.TaggedError(
  'ASSESSMENT_STORED_SCORING_RUNTIME_INVALID',
)<{
  readonly revisionId: string
  readonly calculatorRef: string
  readonly reason: string
}> {}

/** a stored plan this build cannot read; found at boot, never on a results page */
export class StoredScoringPlanUnreadable extends Data.TaggedError(
  'ASSESSMENT_STORED_SCORING_PLAN_UNREADABLE',
)<{
  readonly revisionId: string
  readonly reason: string
}> {
  override get message() {
    return `item revision ${this.revisionId} holds a scoring plan this build cannot read: ${this.reason}`
  }
}

export interface StoredPlanDeps {
  readonly definitions: {
    readonly calculators: ReadonlyMap<string, CalculatorDefinition>
    readonly aggregators: ReadonlyMap<string, AggregatorDriver>
  }
  /**
   * The runtime catalog's verify: does the frozen runtime fact behind a
   * stored plan still hold - the immutable row exists, its hashes match,
   * its profile is one this build interprets. It never contacts an
   * execution process: starting an API server must not require a sandbox
   * to be online (that is request-time availability, not readiness).
   */
  readonly verify: (
    ref: string,
    frozen: FrozenCalculatorContract,
    context: CalculatorHostContext,
  ) => Effect.Effect<void, CalculatorRuntimeError>
}

/** how many revisions one pass reads at a time */
const PAGE = 200

interface StoredPlanRow {
  readonly id: string
  readonly tenantId: string
  readonly batchId: string
  readonly scoringPlan: unknown
}

const pageOf = (after: string | null) =>
  db.query((k) =>
    k
      .selectFrom('AssessmentItemRevision as r')
      .innerJoin('AssessmentItem as i', (join) =>
        join.onRef('i.tenantId', '=', 'r.tenantId').onRef('i.id', '=', 'r.itemId'),
      )
      .select(['r.id', 'r.scoringPlan', 'i.tenantId', 'i.batchId'])
      .$if(after !== null, (q) => q.where('r.id', '>', after!))
      .orderBy('r.id')
      .limit(PAGE)
      .execute(),
  )

/**
 * Whether every frozen plan is one THIS build can actually execute.
 *
 * A plan is never recompiled, so ready has to prove it: that each passes
 * the one canonical reader and names drivers this assembly provides. A
 * frozen review contract keeps an old revision judgeable long after its
 * question moved on, so every stored plan counts, not just the current ones.
 * Refusing ready is the honest answer: it names the revision to fix - or the
 * plugin to reinstall - before anybody is served a defect.
 */
export const auditStoredPlans = (deps: StoredPlanDeps) =>
  Effect.gen(function* () {
    let after: string | null = null
    for (;;) {
      const rows: readonly StoredPlanRow[] = yield* pageOf(after)
      for (const row of rows) {
        const plan = yield* readScoringPlan({ id: row.id, scoringPlan: row.scoringPlan }).pipe(
          Effect.mapError(
            (unreadable) =>
              new StoredScoringPlanUnreadable({
                revisionId: row.id,
                reason: unreadable.reason,
              }),
          ),
        )
        if (!deps.definitions.calculators.has(plan.calculator.ref)) {
          return yield* new StoredScoringDriverMissing({
            kind: 'calculator',
            ref: plan.calculator.ref,
            revisionId: row.id,
          })
        }
        if (!deps.definitions.aggregators.has(plan.aggregator.ref)) {
          return yield* new StoredScoringDriverMissing({
            kind: 'aggregator',
            ref: plan.aggregator.ref,
            revisionId: row.id,
          })
        }
        // and the runtime fact itself, handed over WHOLE: the frozen
        // contract, the runtime reference and the profile versions the plan
        // was proven under. fixed@1 verifies trivially; a calculator whose
        // facts live elsewhere re-proves them here, before the port opens,
        // never on a results page
        yield* deps
          .verify(plan.calculator.ref, frozenCalculatorOf(plan), {
            tenantId: row.tenantId,
            batchId: row.batchId,
          })
          .pipe(
            Effect.mapError(
              (error) =>
                new StoredScoringRuntimeInvalid({
                  revisionId: row.id,
                  calculatorRef: plan.calculator.ref,
                  reason: error.reason,
                }),
            ),
          )
      }
      if (rows.length < PAGE) break
      after = rows[rows.length - 1]!.id
    }
  })
