import { Effect } from 'effect'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import type { ScoreInput, ScoreInputEntry, ScoreInputItem } from './calc.ts'
import type { ScoredEntryRow } from './db.ts'
import { evaluateRecognition } from './evaluate.ts'
import { ScoringUnavailable } from '../errors.ts'
import { countEvaluation, defectAt, reportAt } from './failure-boundary.ts'
import { frozenCalculatorOf, type ScoringPlan } from './plan.ts'

// An account between its facts and its ledger: which pieces of arithmetic it
// waits for, having them done, and handing what they came to to the one scorer
// there is. Where the facts were read from - the round as it stands, or as it
// stood at a moment - is nobody's business here, so both are scored alike.

/** a question as an account is scored by it, with the rule that scores it */
export interface ScoredItem {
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
export interface Account {
  readonly groups: ScoreInput['groups']
  readonly items: ReadonlyMap<string, ScoredItem>
  readonly entries: readonly ScoredEntryRow[]
}

/** one piece of arithmetic an account waits for */
export interface Evaluation {
  readonly item: ScoredItem
  readonly recognition: Readonly<Record<string, unknown>>
}

/**
 * What an evaluation is known by. A calculator sees nothing of a claim but
 * what it was determined as, so claims determined alike are one piece of
 * arithmetic, whoever holds them (the key the settlement proof uses too).
 */
export const keyOf = (itemId: string, recognition: Readonly<Record<string, unknown>>) =>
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
export const evaluationsOf = ({ items, entries }: Account): ReadonlyMap<string, Evaluation> => {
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
export type Amounts = ReadonlyMap<string, bigint | 'unavailable'>

/**
 * The ledger's input: the facts, each with the amount it was found to be
 * worth. Everything it asks `amounts` for is in `evaluationsOf`.
 */
export const ledgerInputOf = (account: Account, amounts: Amounts): ScoreInput => {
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
 * Puts what each of these is worth into `amounts`, as it becomes known.
 *
 * All of them are asked for at once, so a calculator whose arithmetic is
 * done elsewhere can take them together. A rule is prepared once, for
 * whoever is scored by it.
 *
 * An evaluation that fails is not a state a reader can be in: every
 * determination in force was proven against the rule before it stood, and
 * the rule was tried against them before it took effect. So only an outage
 * is anybody's to retry, and is said as one. Anything else - a refusal
 * included - is reported naming the question, and dies rather than quietly
 * scoring it at zero; a caller that would tell somebody which ones they are
 * passes `unscorable`, and those are left without an amount.
 */
export const evaluateInto = (
  amounts: Map<string, bigint | 'unavailable'>,
  round: { readonly tenantId: string; readonly batchId: string },
  runtime: typeof ScoringRuntimeCatalog.Service,
  evaluations: ReadonlyMap<string, Evaluation>,
  unscorable?: (key: string) => void,
): Effect.Effect<void> => {
  const byItem = new Map<string, [key: string, Evaluation][]>()
  for (const one of evaluations) {
    const { id } = one[1].item
    const others = byItem.get(id)
    if (others === undefined) byItem.set(id, [one])
    else others.push(one)
  }
  return Effect.forEach(
    byItem.values(),
    (asked) => {
      const { id: itemId, plan } = asked[0]![1].item
      const site = { ...round, itemId, plan }
      const failed =
        (keys: readonly string[]) =>
        (error: {
          readonly kind: string
          readonly reason: string
        }): Effect.Effect<void, ScoringUnavailable> => {
          if (error.kind === 'unavailable') return Effect.fail(new ScoringUnavailable())
          if (unscorable === undefined) return defectAt(site, error)
          return reportAt(site, error).pipe(
            Effect.andThen(Effect.sync(() => keys.forEach(unscorable))),
          )
        }
      return runtime.prepare(plan.calculator.ref, frozenCalculatorOf(plan), round).pipe(
        Effect.flatMap((calculator) =>
          Effect.forEach(
            asked,
            ([key, { recognition }]) =>
              evaluateRecognition(calculator, { itemId, plan, recognition }).pipe(
                countEvaluation('result'),
                Effect.matchEffect({
                  onSuccess: ({ amount }) => Effect.sync(() => void amounts.set(key, amount)),
                  onFailure: failed([key]),
                }),
              ),
            { concurrency: 'unbounded', discard: true },
          ),
        ),
        Effect.catchTag('ASSESSMENT_CALCULATOR_RUNTIME_ERROR', failed(asked.map(([key]) => key))),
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
