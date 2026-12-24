import { Clock, Effect } from 'effect'
import { transaction, type Orm } from '@qualy/plugin-database/server'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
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
import {
  calcParticipant,
  type Breakdown,
  type ScoreInput,
  type ScoreInputEntry,
  type ScoreInputItem,
} from './calc.ts'
import { evaluateRecognition } from './evaluate.ts'
import { countEvaluation, mapResultFailure, mapRuntimeFailure } from './failure-boundary.ts'
import { frozenCalculatorOf } from './plan.ts'
import { readScoringPlan } from './read-plan.ts'
import type { ScoringPlan } from './plan.ts'
import { participantEntries, participantRowByUser, type ScoredEntryRow } from './db.ts'
import { linkingOnly } from './linking.ts'
import type { AccountReading } from '../entry/participant-db.ts'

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

/** a question as an account is scored by it: its rule is the one in force */
interface ScoredItem {
  readonly id: string
  readonly title: string
  readonly scoreGroupId: string
  readonly sortOrder: number
  readonly status: string
  readonly createdAt: number
  readonly plan: ScoringPlan
  /** it grants everybody an amount, and nobody files it */
  readonly derived: boolean
}

/** everything one account is built from, as of the moment it was read */
interface Account {
  readonly groups: ScoreInput['groups']
  readonly items: ReadonlyMap<string, ScoredItem>
  readonly entries: readonly ScoredEntryRow[]
}

/** one piece of arithmetic an account waits for */
interface Evaluation {
  readonly item: ScoredItem
  readonly recognition: Readonly<Record<string, unknown>>
}

/**
 * What an evaluation is known by. A calculator sees nothing of a claim but
 * what it was determined as, so claims determined alike are one piece of
 * arithmetic, whoever holds them (the key the settlement proof uses too).
 */
const keyOf = (itemId: string, recognition: Readonly<Record<string, unknown>>) =>
  `${itemId}:${hashCanonicalJson(recognition)}`
const derivedKeyOf = (itemId: string) => `derived:${itemId}`

/**
 * Whether anybody can be scored by a question. A draft or a voided one never
 * reaches the arithmetic, and its rule is never prepared: one that cannot be
 * must not take down an account it does not contribute to.
 */
const inUse = (item: ScoredItem): boolean => item.status === 'active'

/**
 * Everything reading this account has to evaluate, each thing once: one per
 * question that grants an amount on its own, and one per distinct
 * determination among the approved claims on questions in use.
 */
const evaluationsOf = ({ items, entries }: Account): ReadonlyMap<string, Evaluation> => {
  const needed = new Map<string, Evaluation>()
  for (const item of items.values()) {
    if (inUse(item) && item.derived) needed.set(derivedKeyOf(item.id), { item, recognition: {} })
  }
  for (const { itemId, status, recognition } of entries) {
    const item = items.get(itemId)
    if (status !== 'approved' || item === undefined || !inUse(item)) continue
    needed.set(keyOf(itemId, recognition), { item, recognition })
  }
  return needed
}

/** what an evaluation came to; an outage is said instead of an amount */
type Amounts = ReadonlyMap<string, bigint | 'unavailable'>

/**
 * The ledger's input: the facts, each with the amount it was found to be
 * worth. Everything it asks `amounts` for is in `evaluationsOf`.
 */
const ledgerInputOf = (account: Account, amounts: Amounts): ScoreInput => {
  const worth = (key: string): bigint => {
    const amount = amounts.get(key)
    if (typeof amount !== 'bigint') throw new Error(`the account was opened without ${key}`)
    return amount
  }
  const items = [...account.items.values()].map((item): ScoreInputItem => {
    const common = {
      id: item.id,
      title: item.title,
      scoreGroupId: item.scoreGroupId,
      sortOrder: item.sortOrder,
      createdAt: item.createdAt,
      calculatorRef: item.plan.calculator.ref,
      aggregator: item.plan.aggregator,
    }
    // the ledger prints what it must of a question out of use from itself
    if (!inUse(item)) {
      return { ...common, standing: item.status === 'draft' ? 'unpublished' : 'withdrawn' }
    }
    return item.derived
      ? { ...common, standing: 'granted', derivedAmount: worth(derivedKeyOf(item.id)) }
      : { ...common, standing: 'scored' }
  })
  const entries = account.entries.map((entry): ScoreInputEntry => {
    const item = account.items.get(entry.itemId)
    const common = {
      id: entry.id,
      itemId: entry.itemId,
      revisionId: entry.revisionId,
      createdAt: entry.createdAt,
    }
    const counts = item !== undefined && inUse(item)
    if (entry.status !== 'approved' || !counts) {
      // A claim that was put to somebody and is no longer counted stays
      // in the account at zero (§32.30): a refusal, and equally a claim
      // the office withdrew afterwards - both need a line to appeal
      // from, and an absence is nothing to anchor on. Everything else -
      // never submitted, still undecided, or under a question that is
      // no longer scored at all - has no line and no amount; a question
      // that was withdrawn carries its own line instead of one per
      // claim. Said as one of the ledger's own three standings rather
      // than by narrowing a lifecycle column, so "approved with no
      // amount" is not a shape this can produce at all. A claim
      // cancelled because its question was withdrawn has no line either,
      // even once the question is restored: nobody refused it, and the
      // question's own withdrawal is what there was to answer for.
      //
      // A fact the office recorded and then revoked keeps a line too
      // (ruling of 2026-09-25 #25): it was never submitted, but it was
      // in force - counted, and appealable - so taking it back is part
      // of the account, said as revoked rather than as a score of zero.
      const recorded = entry.source === 'record' || entry.source === 'import'
      const revoked = entry.status === 'voided' && !entry.voidedWithItem && recorded
      const excluded =
        counts &&
        (entry.status === 'rejected' ||
          revoked ||
          (entry.status === 'voided' && entry.wasSubmitted && !entry.voidedWithItem))
      return excluded
        ? { ...common, standing: 'excluded', revoked }
        : { ...common, standing: 'unscored' }
    }
    // the table refuses an approved claim without a determination, so
    // one here is a broken invariant rather than a value to fall back
    // from - scoring it as if it had been recognised as nothing would
    // hide exactly the row somebody needs to find
    if (entry.recognitionId === null) {
      throw new Error(
        `entry ${entry.id} is approved with no recognition; the claim and what it was recognised as have come apart`,
      )
    }
    return {
      ...common,
      standing: 'counted',
      recognitionId: entry.recognitionId,
      amount: worth(keyOf(entry.itemId, entry.recognition)),
    }
  })
  return { groups: account.groups, items, entries }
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
   * Puts what each of these is worth into `amounts`, as it becomes known.
   *
   * All of them are asked for at once, so a calculator whose arithmetic is
   * done elsewhere can take them together. A rule is prepared once, for
   * whoever is scored by it.
   *
   * An evaluation that fails is not a state a reader can be in: every
   * determination in force was proven against the rule before it stood, and
   * the rule was tried against them before it took effect. So only an outage
   * is anybody's to retry, and is said as one; anything else - a refusal
   * included - dies naming the question rather than quietly scoring it at
   * zero.
   */
  const evaluateInto = (
    amounts: Map<string, bigint | 'unavailable'>,
    tenantId: string,
    batchId: string,
    runtime: typeof ScoringRuntimeCatalog.Service,
    evaluations: ReadonlyMap<string, Evaluation>,
  ) => {
    const byItem = new Map<string, [key: string, Evaluation][]>()
    for (const one of evaluations) {
      const { id } = one[1].item
      byItem.set(id, [...(byItem.get(id) ?? []), one])
    }
    return Effect.forEach(
      byItem.values(),
      (asked) => {
        const { id: itemId, plan } = asked[0]![1].item
        const site = { tenantId, batchId, itemId, plan }
        return runtime
          .prepare(plan.calculator.ref, frozenCalculatorOf(plan), { tenantId, batchId })
          .pipe(
            Effect.catch((error) => mapRuntimeFailure('result', site, error)),
            Effect.flatMap((calculator) =>
              Effect.forEach(
                asked,
                ([key, { recognition }]) =>
                  evaluateRecognition(calculator, { itemId, plan, recognition }).pipe(
                    countEvaluation('result'),
                    Effect.catch((error) => mapResultFailure(site, error)),
                    Effect.tap(({ amount }) => Effect.sync(() => amounts.set(key, amount))),
                  ),
                { concurrency: 'unbounded', discard: true },
              ),
            ),
            Effect.catchTag('ASSESSMENT_SCORING_UNAVAILABLE', () =>
              Effect.sync(() => {
                for (const [key] of asked) if (!amounts.has(key)) amounts.set(key, 'unavailable')
              }),
            ),
          )
      },
      { concurrency: 'unbounded', discard: true },
    )
  }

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
    yield* evaluateInto(amounts, tenantId, batchId, runtime, evaluations)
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
          tenantId,
          batchId,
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
