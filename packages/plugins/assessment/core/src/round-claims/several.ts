import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { db, uuids } from '../db/sql.ts'
import type { InterventionMethods } from '../entry/intervention.ts'
import { BatchNotFound, BatchReadOnly, type EntryPayloadInvalid } from '../errors.ts'
import type { ContestMethods } from '../review/contest.ts'
import type { ResponseWithin } from '../review/terms.ts'
import { dieQuery } from '../server/context.ts'
import type { RoundClaimsDeps } from './asking.ts'

// The same act on several claims at once, for one reason.
//
// Each is done by itself, exactly as it would be from the claim's own page:
// asked everything again, in a transaction of its own, telling its owner. One
// that cannot be done stops none of the others, and is answered with why.
// There are two of them and no third: passing a claim takes looking at it.

export interface SeveralDeps extends RoundClaimsDeps {
  readonly intervene: InterventionMethods['interveneOnEntry']
  readonly reopen: ContestMethods['reopenEntry']
}

/** what came of it for one of them: done, or the reason it was not */
export interface ActedOn {
  readonly entryId: string
  readonly refused: string | null
}

export interface SeveralMethods {
  readonly returnClaims: (
    tenantId: string,
    batchId: string,
    input: {
      readonly entryIds: readonly string[]
      readonly reason: string
      readonly within?: ResponseWithin | null | undefined
    },
    as: Principal,
  ) => Effect.Effect<
    readonly ActedOn[],
    BatchNotFound | BatchReadOnly | AccessDenied | EntryPayloadInvalid
  >
  readonly reopenClaims: (
    tenantId: string,
    batchId: string,
    input: { readonly entryIds: readonly string[]; readonly reason: string },
    as: Principal,
  ) => Effect.Effect<readonly ActedOn[], BatchNotFound | BatchReadOnly | AccessDenied>
}

/** the ones of these claims that are the round's */
const claimsOfRound = (tenantId: string, batchId: string, entryIds: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where((eb) => eb('id', '=', eb.fn.any(uuids(entryIds))))
        .execute(),
    )
    .pipe(Effect.map((rows) => new Set(rows.map(({ id }) => id))))

export const makeSeveral = (deps: SeveralDeps): SeveralMethods => {
  const { withDb } = deps

  const writable = Effect.fnUntraced(function* (tenantId: string, batchId: string) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (batch === null) return yield* new BatchNotFound()
    if (batch.status === 'archived') return yield* new BatchReadOnly()
  })

  /** one after another: they all wait for the round's own lock anyway */
  const eachOf = <E, R>(
    tenantId: string,
    batchId: string,
    entryIds: readonly string[],
    act: (entryId: string) => Effect.Effect<string | null, E, R>,
  ) =>
    Effect.gen(function* () {
      const asked = [...new Set(entryIds)]
      const known = yield* dieQuery(withDb(claimsOfRound(tenantId, batchId, asked)))
      return yield* Effect.forEach(asked, (entryId) =>
        (known.has(entryId) ? act(entryId) : Effect.succeed<string | null>('entry-not-found')).pipe(
          Effect.map((refused): ActedOn => ({ entryId, refused })),
        ),
      )
    })

  const returnClaims: SeveralMethods['returnClaims'] = Effect.fn('Assessment.returnClaims')(
    function* (tenantId, batchId, { entryIds, reason, within }, as) {
      yield* writable(tenantId, batchId)
      yield* deps.requireRosterReach(as, tenantId, batchId)
      return yield* eachOf(tenantId, batchId, entryIds, (entryId) =>
        deps
          .intervene(
            tenantId,
            entryId,
            { kind: 'return-for-revision', reason, within: within ?? null },
            as,
          )
          .pipe(
            Effect.as<string | null>(null),
            Effect.catchTag('ASSESSMENT_ENTRY_ACTION_REFUSED', (error) =>
              Effect.succeed(error.reason),
            ),
            Effect.catchTag('ASSESSMENT_ENTRY_NOT_FOUND', () => Effect.succeed('entry-not-found')),
          ),
      )
    },
  )

  const reopenClaims: SeveralMethods['reopenClaims'] = Effect.fn('Assessment.reopenClaims')(
    function* (tenantId, batchId, { entryIds, reason }, as) {
      yield* writable(tenantId, batchId)
      const decision = yield* deps.authorize(as, 'assessment.review.reopen', batchId)
      if (!decision.allowed && decision.layer === 'authority') {
        return yield* new AccessDenied({ reason: 'cannot reopen reviews in this batch' })
      }
      return yield* eachOf(tenantId, batchId, entryIds, (entryId) =>
        deps.reopen(tenantId, entryId, { reason }, as).pipe(
          Effect.as<string | null>(null),
          Effect.catchTag('ASSESSMENT_ENTRY_ACTION_REFUSED', (error) =>
            Effect.succeed(error.reason),
          ),
          Effect.catchTag('ASSESSMENT_REVIEW_NOT_FOUND', () => Effect.succeed('entry-not-found')),
        ),
      )
    },
  )

  return { returnClaims, reopenClaims }
}
