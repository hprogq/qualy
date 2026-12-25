import { Effect } from 'effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import { type Orm, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { MAX_ACCOUNT_EVALUATIONS } from '../api/limits.ts'
import { oneBatch } from '../batch/db.ts'
import { claimNamesOf, type NamedClaim } from '../entry/naming-db.ts'
import {
  BatchNotFound,
  ParticipantNotFound,
  ScoringAccountTooLarge,
  ScoringUnavailable,
} from '../errors.ts'
import { begunAt } from '../history/db.ts'
import {
  accountAt,
  addedUp,
  type Facts,
  matters,
  type Move,
  movesOf,
  pricesOf,
  stepsOf,
  type Told,
} from '../history/score-moves.ts'
import { determinationsByIdOf, notesAbout } from '../history/score-moves-db.ts'
import { itemsOf, revisionsByIdOf } from '../item/db.ts'
import { groupsOf } from '../item/group-db.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { evaluateInto, type Evaluation } from '../scoring/accounts.ts'
import type { ScoringCatalogs } from '../scoring/calc.ts'
import { participantRowByUser } from '../scoring/db.ts'
import type { ScoringPlan } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'

// How the reader's own total came about, for the page that shows it.

export interface ScoreMove extends Omit<Move, 'about'> {
  /** the first few claims it was about, and how many there were */
  readonly claims: readonly NamedClaim[]
  /** the questions or groups it was about, by name */
  readonly named: readonly { readonly id: string; readonly name: string }[]
  readonly count: number
}

export interface ScoreMovePage {
  readonly items: readonly ScoreMove[]
  readonly nextCursor: string | null
  /** the total over time, with the first page only */
  readonly points: Told['points'] | null
}

export interface ScoreMoveMethods {
  readonly listMyScoreMoves: (
    tenantId: string,
    batchId: string,
    page: { readonly cursor?: string | undefined; readonly limit?: string | undefined },
    as: Principal,
  ) => Effect.Effect<
    ScoreMovePage,
    | BatchNotFound
    | ParticipantNotFound
    | AccessDenied
    | BadRequest
    | ScoringUnavailable
    | ScoringAccountTooLarge,
    ScoringRuntimeCatalog
  >
}

/** how many moves come at a time, unless somebody says */
const PAGE = 30

/** how many of the claims an operation settled at once are named */
const NAMED = 3

/**
 * The most arithmetic one answer waits for. An account is held to its own
 * ceiling as it stands; its past may name rules that have been replaced
 * since, and each of those is asked again.
 */
const MOST_PRICES = 4 * MAX_ACCOUNT_EVALUATIONS

export const makeScoreMoveMethods = (deps: {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  readonly requireBatchVisible: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<void, AccessDenied>
  readonly itemTypes: ReadonlyMap<string, { readonly interaction: string }>
  readonly catalogs: ScoringCatalogs
}): ScoreMoveMethods => {
  const granting = [...deps.itemTypes].flatMap(([type, { interaction }]) =>
    interaction === 'derived' ? [type] : [],
  )

  /** everything it is told from, read at one moment and let go of before any arithmetic */
  const read = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    participantId: string,
  ) {
    return yield* transaction(
      Effect.gen(function* () {
        const notes = yield* notesAbout(tenantId, batchId, participantId, granting)
        const ids = (kind: 'item' | 'entry', of: 'revision' | 'recognition') => [
          ...new Set(
            notes.flatMap((note) => {
              const id =
                note.kind !== kind || note.state === null
                  ? null
                  : (note.state as { readonly [key in typeof of]?: string | null })[of]
              return id == null ? [] : [id]
            }),
          ),
        ]
        return {
          notes,
          begun: yield* begunAt(tenantId, batchId),
          revisions: yield* revisionsByIdOf(tenantId, ids('item', 'revision')),
          determinations: yield* determinationsByIdOf(tenantId, ids('entry', 'recognition')),
        }
      }),
      { isolation: 'repeatable read', readOnly: true },
    )
  })

  const told = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    participantId: string,
    runtime: typeof ScoringRuntimeCatalog.Service,
  ) {
    const found = yield* read(tenantId, batchId, participantId)
    if (found.begun === null) return { moves: [], points: [] } satisfies Told
    const plans = new Map<string, ScoringPlan>()
    for (const [id, revision] of found.revisions)
      plans.set(id, yield* Effect.orDie(readScoringPlan(revision)))
    const facts: Facts = {
      plans,
      determinations: found.determinations,
      granting: new Set(granting),
    }
    const all = stepsOf(found.notes)
    const start = all.findLast((step) => step.at <= found.begun!)
    const opening = start?.standing.here === true ? accountAt(start.standing, facts) : null
    const steps = all
      .filter((step) => step.at > found.begun! && matters(step, facts))
      .map((step) => ({ step, account: accountAt(step.standing, facts) }))
    const needed = pricesOf([
      ...(opening === null ? [] : [opening]),
      ...steps.map(({ account }) => account),
    ])
    if (needed.size > MOST_PRICES)
      return yield* new ScoringAccountTooLarge({ evaluations: needed.size, limit: MOST_PRICES })
    // a rule's own arithmetic goes together: one rule is prepared once
    const byRule = new Map<string, (readonly [string, Evaluation])[]>()
    for (const one of needed) {
      const { planHash } = one[1].item.plan
      const others = byRule.get(planHash)
      if (others === undefined) byRule.set(planHash, [one])
      else others.push(one)
    }
    const prices = new Map<string, bigint | 'unavailable'>()
    yield* Effect.forEach(
      byRule.values(),
      // what a rule replaced long ago can no longer say is left without an
      // amount, and the account of that time with it
      (asked) => evaluateInto(prices, { tenantId, batchId }, runtime, new Map(asked), () => {}),
      { concurrency: 'unbounded', discard: true },
    )
    if ([...prices.values()].includes('unavailable')) return yield* new ScoringUnavailable()
    const openingAccount = opening === null ? null : addedUp(opening, prices, deps.catalogs)
    return movesOf(
      openingAccount === null ? null : { at: found.begun, account: openingAccount },
      steps.map(({ step, account }) => ({
        step,
        account: addedUp(account, prices, deps.catalogs),
      })),
      facts,
    )
  })

  return {
    listMyScoreMoves: Effect.fn('Assessment.listMyScoreMoves')(
      function* (tenantId, batchId, page, as) {
        const runtime = yield* ScoringRuntimeCatalog
        const limit = pageSize(page.limit, PAGE)
        const about = `score-moves:${tenantId}:${batchId}:${as.userId}`
        const after = readQueryCursor(page.cursor, about, ['text'])
        if (after === null) return yield* cursorUnusable()
        const before = after?.[0]
        return yield* deps.withDb(
          Effect.gen(function* () {
            const batch = yield* oneBatch(tenantId, batchId)
            if (!batch) return yield* new BatchNotFound()
            yield* deps.requireBatchVisible(tenantId, batchId, as)
            const participant = yield* participantRowByUser(tenantId, batchId, as.userId)
            if (participant === null) return yield* new ParticipantNotFound()
            const { moves, points } = yield* told(tenantId, batchId, participant.id, runtime)
            const latest = moves.toReversed()
            const left =
              before === undefined
                ? latest
                : latest.filter((move) => BigInt(move.position) < BigInt(before))
            const shown = left.slice(0, limit)
            const names = new Map(
              (yield* claimNamesOf(
                tenantId,
                [...new Set(shown.flatMap((move) => move.about.slice(0, NAMED)))],
                'current',
              )).map((claim) => [claim.entryId, claim]),
            )
            const titles = new Map([
              ...(yield* itemsOf(tenantId, batchId)).map((item) => [item.id, item.title] as const),
              ...(yield* groupsOf(tenantId, batchId)).map((one) => [one.id, one.name] as const),
            ])
            return {
              items: shown.map(({ about: all, ...move }): ScoreMove => {
                const few = all.slice(0, NAMED)
                return {
                  ...move,
                  claims: few.flatMap((id) => names.get(id) ?? []),
                  named: few.flatMap((id) => {
                    const name = titles.get(id)
                    return name === undefined ? [] : [{ id, name }]
                  }),
                  count: all.length,
                }
              }),
              nextCursor:
                left.length > limit ? encodeQueryCursor(about, [shown.at(-1)!.position]) : null,
              points: before === undefined ? points : null,
            }
          }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
        )
      },
    ),
  }
}
