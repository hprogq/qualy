import { Effect } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { MAX_ACCOUNT_EVALUATIONS } from '../api/limits.ts'
import {
  BatchNotFound,
  ParticipantNotFound,
  ScoringAccountTooLarge,
  ScoringUnavailable,
} from '../errors.ts'
import { oneBatch } from '../batch/db.ts'
import { oneParticipant } from '../roster/db.ts'
import { calcParticipant, type Breakdown } from './calc.ts'
import { accountsOf, type ItemTypes } from './reading.ts'
import { participantRowByUser } from './db.ts'
import { linkingOnly } from './linking.ts'
import type { AccountReading } from '../entry/participant-db.ts'
import { evaluateInto, evaluationsOf, ledgerInputOf } from './accounts.ts'

// The two halves of scoring, joined here and nowhere else: facts are
// gathered, amounts are evaluated against each item's frozen plan, and only
// then does the pure ledger open. Nothing in this file computes a number.
//
// Which plan an entry is scored by is the item's CURRENT revision - the
// arithmetic in force today, not the arithmetic in force the day the student
// filed. That is the behaviour this system has always had; Phase 5 moves
// where evaluation happens without moving which configuration answers.

export interface MyResultView extends Breakdown {
  readonly mode: 'provisional'
}

export interface ScoringMethods {
  /**
   * Carries the runtime catalog as an explicit requirement: the Assessment
   * service is built in the services phase, below the runtime bindings, so
   * a method that evaluates acquires the catalog when it RUNS - above the
   * runtime phase, where the composition root discharges it. Never through
   * a captured field, never through a late-bound global.
   */
  readonly getMyResult: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    MyResultView,
    | BatchNotFound
    | ParticipantNotFound
    | ScoringUnavailable
    | ScoringAccountTooLarge
    | AccessDenied,
    ScoringRuntimeCatalog
  >
  /**
   * One named participant's account, for whoever administers the round.
   *
   * The same arithmetic as `getMyResult` and deliberately the same shape: a
   * participant reading their own standing and an administrator checking it
   * must not be looking at two explanations of one number. What differs is
   * only which door it comes through - a membership row of one's own there,
   * administrative reach over this roster here.
   */
  readonly getParticipantResult: (
    tenantId: string,
    batchId: string,
    participantId: string,
    as: Principal,
  ) => Effect.Effect<
    MyResultView,
    | BatchNotFound
    | ParticipantNotFound
    | ScoringUnavailable
    | ScoringAccountTooLarge
    | AccessDenied,
    ScoringRuntimeCatalog
  >
}

export interface ScoringDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  /** the same visibility every batch read passes through */
  readonly requireBatchVisible: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<void, AccessDenied>
  /**
   * The staff account's door: administrative reach over this round's
   * roster, or re-determining or recording authority over this participant,
   * and which of their claims that reader may open - every one, or the
   * administrative ones for a recorder (assessment-design §30 #12). The same
   * refusal whether the id names nobody or somebody out of reach.
   */
  readonly requireAccountReach: (
    as: Principal,
    tenantId: string,
    batchId: string,
    participantId: string,
  ) => Effect.Effect<AccountReading, AccessDenied>
  readonly itemTypes: ItemTypes
  readonly catalogs: {
    readonly aggregators: ReadonlyMap<string, { readonly kind: string }>
  }
}

export const makeScoringMethods = (deps: ScoringDeps): ScoringMethods => {
  const { withDb } = deps

  /**
   * One participant's account, once the reader has been let in.
   *
   * Both doors end here, and that is the point: the number a participant
   * reads and the number an administrator checks are produced by one piece
   * of arithmetic, so there is no second explanation of the same total to
   * drift from the first. The doors differ and nothing after them does.
   */
  const accountOf = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    participantId: string,
    runtime: typeof ScoringRuntimeCatalog.Service,
  ) {
    const account = (yield* accountsOf(deps.itemTypes, tenantId, batchId, [participantId]))(
      participantId,
    )
    const evaluations = evaluationsOf(account)
    // counted before anything runs, so an account past the ceiling is
    // refused whole rather than scored in part
    if (evaluations.size > MAX_ACCOUNT_EVALUATIONS) {
      return yield* new ScoringAccountTooLarge({
        evaluations: evaluations.size,
        limit: MAX_ACCOUNT_EVALUATIONS,
      })
    }
    const amounts = new Map<string, bigint | 'unavailable'>()
    yield* evaluateInto(amounts, { tenantId, batchId }, runtime, evaluations)
    // the whole account waits for an outage rather than printing part of one
    if ([...amounts.values()].includes('unavailable')) return yield* new ScoringUnavailable()
    return {
      mode: 'provisional' as const,
      ...calcParticipant(deps.catalogs, ledgerInputOf(account, amounts)),
    }
  })

  const getMyResult: ScoringMethods['getMyResult'] = Effect.fn('Assessment.getMyResult')(
    function* (tenantId, batchId, as) {
      const runtime = yield* ScoringRuntimeCatalog
      return yield* withDb(
        Effect.gen(function* () {
          const batch = yield* oneBatch(tenantId, batchId)
          if (!batch) return yield* new BatchNotFound()
          // the same visibility as every other read of the round: a member
          // is told about it when it begins, and keeps it once archived. The
          // membership row then keeps its historical standing - excluded
          // members still read the round they took part in - but a row alone
          // never opens a round that has not begun.
          yield* deps.requireBatchVisible(tenantId, batchId, as)
          const participant = yield* participantRowByUser(tenantId, batchId, as.userId)
          if (participant === null) return yield* new ParticipantNotFound()
          return yield* accountOf(tenantId, batchId, participant.id, runtime)
        }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  const getParticipantResult: ScoringMethods['getParticipantResult'] = Effect.fn(
    'Assessment.getParticipantResult',
  )(function* (tenantId, batchId, participantId, as) {
    const runtime = yield* ScoringRuntimeCatalog
    return yield* withDb(
      Effect.gen(function* () {
        const batch = yield* oneBatch(tenantId, batchId)
        if (!batch) return yield* new BatchNotFound()
        // Administering this roster, or viewing all claims, re-determining
        // or recording over this person, is the whole authorization: a
        // reader without any learns nothing about who is on somebody else's
        // roster, not even whether the id they guessed is one. A recorder
        // reads every line and amount, and no line names a claim, since they
        // open none of this person's claims here.
        const reading = yield* deps.requireAccountReach(as, tenantId, batchId, participantId)
        // scoped to this batch by the query itself, so an id from another
        // round reads as no such participant rather than as somebody else's
        const participant = yield* oneParticipant(tenantId, batchId, participantId)
        if (participant === null) return yield* new ParticipantNotFound()
        const account = yield* accountOf(tenantId, batchId, participant.id, runtime)
        if (reading === 'whole') return account
        return linkingOnly(account, new Set())
      }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
    )
  })

  return { getMyResult, getParticipantResult }
}
