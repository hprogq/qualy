import { Clock, Effect } from 'effect'
import { transaction, type Orm } from '@qualy/plugin-database/server'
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
import { groupsOf } from '../item/group-db.ts'
import { itemsOf, revisionsByIdOf } from '../item/db.ts'
import { calcParticipant, type Breakdown } from './calc.ts'
import { readScoringPlan } from './read-plan.ts'
import { participantEntries, participantRowByUser, type ScoredEntryRow } from './db.ts'
import { linkingOnly } from './linking.ts'
import type { AccountReading } from '../entry/participant-db.ts'
import {
  evaluateInto,
  evaluationsOf,
  ledgerInputOf,
  type Account,
  type Evaluation,
  type ScoredItem,
} from './accounts.ts'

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
  /**
   * The current totals of a page of people, by the same arithmetic as their
   * accounts, within what one request may spend (PAGE_SCORING). The people
   * it does not reach come back deferred rather than slowing the page down;
   * a failure of one account is said on its row, not as the page's.
   */
  readonly listParticipantScores: (
    tenantId: string,
    batchId: string,
    participantIds: readonly string[],
    as: Principal,
  ) => Effect.Effect<
    readonly ParticipantScore[],
    BatchNotFound | ParticipantNotFound | AccessDenied,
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
  /**
   * The same door, asked of a page of people at once: every id has to name
   * somebody the reader may open, or the whole question is refused.
   */
  readonly requireAccountsReach: (
    as: Principal,
    tenantId: string,
    batchId: string,
    participantIds: readonly string[],
  ) => Effect.Effect<void, AccessDenied | ParticipantNotFound>
  readonly itemTypes: ReadonlyMap<string, { readonly interaction: string }>
  readonly catalogs: {
    readonly aggregators: ReadonlyMap<string, { readonly kind: string }>
  }
}

/**
 * What one request for a page of totals may spend before it stops and hands
 * the rest back unscored: the arithmetic of a few whole accounts, and a few
 * seconds. One person asked about alone gets the ceiling of one account and a
 * longer wait, since that is the request that has to answer.
 */
export const PAGE_SCORING = { evaluations: 2 * MAX_ACCOUNT_EVALUATIONS, millis: 4_000 }
export const ONE_SCORING = { millis: 15_000 }

/** one person's current total, or why this request did not give it */
export type ParticipantScore =
  | { readonly participantId: string; readonly state: 'scored'; readonly total: string }
  | {
      readonly participantId: string
      readonly state: 'unavailable'
      readonly reason: 'scoring-unavailable' | 'account-too-large' | 'timed-out'
    }
  | { readonly participantId: string; readonly state: 'deferred' }

const unavailable = (
  participantId: string,
  reason: 'scoring-unavailable' | 'account-too-large' | 'timed-out',
): ParticipantScore => ({ participantId, state: 'unavailable', reason })

export const makeScoringMethods = (deps: ScoringDeps): ScoringMethods => {
  const { withDb } = deps

  /**
   * Every fact these accounts are built from, as of one moment.
   *
   * One snapshot. The default isolation would let each statement see its own
   * instant, so an administrator saving a question between two of them
   * produces an account assembled out of the old grouping and the new
   * arithmetic - a state the database never held. A provisional total is
   * allowed to be different a second later; it is not allowed to be
   * internally torn. What the accounts have in common is read once, however
   * many there are.
   *
   * The transaction ends before anything is evaluated: a calculator may run
   * for a while, and holding a connection open across it would put arbitrary
   * arithmetic inside a database transaction's lifetime.
   */
  const accountsOf = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    participantIds: readonly string[],
  ) {
    const read = yield* transaction(
      Effect.gen(function* () {
        const groups = yield* groupsOf(tenantId, batchId)
        const items = yield* itemsOf(tenantId, batchId)
        // by the exact revisions those items name, not by chasing the
        // pointer again: re-reading it is what let the plan come from a
        // later moment than the question it belongs to
        const revisions = yield* revisionsByIdOf(
          tenantId,
          items.flatMap((item) =>
            item.currentRevisionId === null ? [] : [item.currentRevisionId],
          ),
        )
        const entries = yield* participantEntries(tenantId, batchId, participantIds)
        return { groups, items, revisions, entries }
      }),
      { isolation: 'repeatable read', readOnly: true },
    )
    const items = new Map<string, ScoredItem>()
    for (const item of read.items) {
      // an item that was never configured has no arithmetic and can
      // have no entries; it simply is not part of the account
      const revision =
        item.currentRevisionId === null ? undefined : read.revisions.get(item.currentRevisionId)
      if (revision === undefined) continue
      items.set(item.id, {
        id: item.id,
        title: item.title,
        scoreGroupId: item.scoreGroupId,
        sortOrder: item.sortOrder,
        status: item.status,
        createdAt: item.createdAt,
        plan: yield* Effect.orDie(readScoringPlan(revision)),
        derived: deps.itemTypes.get(item.itemType)?.interaction === 'derived',
      })
    }
    const groups = read.groups.map((group) => ({
      id: group.id,
      parentGroupId: group.parentGroupId,
      name: group.name,
      cap: group.cap,
      floor: group.floor,
      sortOrder: group.sortOrder,
    }))
    const entries = new Map<string, ScoredEntryRow[]>(participantIds.map((id) => [id, []]))
    for (const entry of read.entries) entries.get(entry.participantId)!.push(entry)
    return (participantId: string): Account => ({
      groups,
      items,
      entries: entries.get(participantId) ?? [],
    })
  })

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
    const account = (yield* accountsOf(tenantId, batchId, [participantId]))(participantId)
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

  const listParticipantScores: ScoringMethods['listParticipantScores'] = Effect.fn(
    'Assessment.listParticipantScores',
  )(function* (tenantId, batchId, participantIds, as) {
    const runtime = yield* ScoringRuntimeCatalog
    return yield* withDb(
      Effect.gen(function* () {
        const batch = yield* oneBatch(tenantId, batchId)
        if (!batch) return yield* new BatchNotFound()
        const wanted = [...new Set(participantIds)]
        yield* deps.requireAccountsReach(as, tenantId, batchId, wanted)
        const alone = wanted.length === 1
        const deadline =
          (yield* Clock.currentTimeMillis) + (alone ? ONE_SCORING.millis : PAGE_SCORING.millis)
        const accountOfOne = yield* accountsOf(tenantId, batchId, wanted)
        // As far down the page as its arithmetic reaches, in the page's own
        // order: the people somebody sees first are the ones scored first
        // when there is not enough for everybody. The first account always
        // fits: a page may spend more than one account's ceiling.
        const reached = new Map<string, ReadonlyMap<string, Evaluation>>()
        const tooLarge = new Set<string>()
        let spent = 0
        for (const participantId of wanted) {
          const evaluations = evaluationsOf(accountOfOne(participantId))
          if (evaluations.size > MAX_ACCOUNT_EVALUATIONS) {
            tooLarge.add(participantId)
            continue
          }
          spent += evaluations.size
          if (!alone && spent > PAGE_SCORING.evaluations) break
          reached.set(participantId, evaluations)
        }
        const amounts = new Map<string, bigint | 'unavailable'>()
        yield* evaluateInto(
          amounts,
          { tenantId, batchId },
          runtime,
          new Map([...reached.values()].flatMap((evaluations) => [...evaluations])),
        ).pipe(Effect.timeoutOption(deadline - (yield* Clock.currentTimeMillis)))
        const scores = wanted.map((participantId): ParticipantScore => {
          if (tooLarge.has(participantId)) return unavailable(participantId, 'account-too-large')
          const evaluations = reached.get(participantId)
          if (evaluations === undefined) return { participantId, state: 'deferred' }
          const found = [...evaluations.keys()].map((key) => amounts.get(key))
          if (found.includes('unavailable')) {
            return unavailable(participantId, 'scoring-unavailable')
          }
          // Out of time before this one was known. Asked about alone, the
          // time was all this person's, and that is the answer; on a page,
          // it is simply not reached.
          if (found.includes(undefined)) {
            return alone
              ? unavailable(participantId, 'timed-out')
              : { participantId, state: 'deferred' }
          }
          const { total } = calcParticipant(
            deps.catalogs,
            ledgerInputOf(accountOfOne(participantId), amounts),
          )
          return { participantId, state: 'scored', total }
        })
        return scores
      }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
    )
  })

  return { getMyResult, getParticipantResult, listParticipantScores }
}
