import { Effect } from 'effect'
import type { QueryFailed } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { BatchNotFound, ParticipantNotFound } from '../errors.ts'
import { unnamedUnlessOwn, reviewersVeiled as veiledFor } from '../review/veil.ts'
import { participantRowByUser } from '../scoring/db.ts'
import {
  markMyEntriesRead,
  markMyEntryRead as markOwnEntryRead,
  unreadEntryIdsOf,
} from './attention-db.ts'
import type { EntryDeps } from './deps.ts'
import { identityPartsOf, type LinePart, lineOf } from './identity.ts'
import { claimNamesOf } from './naming-db.ts'
import { requiredOf } from './required.ts'
import { myActionRowsOf, myDraftRowsOf } from './task-db.ts'

// What is new or waiting for whoever filed.

/** one of the reader's claims that waits for them */
interface WaitingClaim {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  /** the claim's identity line, as every list names it */
  readonly name: readonly LinePart[]
}

/** what whoever filed has to look at, and to do */
export interface OwnerTasks {
  /** the claims with results their owner has not opened */
  readonly unreadEntryIds: readonly string[]
  /** what they were asked for, and what came back to them */
  readonly actions: readonly (WaitingClaim & {
    readonly kind: 'supplement' | 'revision'
    readonly at: string
    readonly who: string | null
    readonly summary: string | null
    readonly dueAt: string | null
  })[]
  /** what they have begun and not handed in */
  readonly drafts: readonly (WaitingClaim & {
    readonly savedAt: string
    /** how many fields it still has to say something in */
    readonly missing: number
  })[]
}

export interface AttentionMethods {
  readonly markMyEntryRead: (
    tenantId: string,
    batchId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<{ ok: true }, BatchNotFound | ParticipantNotFound | AccessDenied>
  /** every result there is by now, without opening one after another */
  readonly markMyEntriesRead: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<{ ok: true }, BatchNotFound | ParticipantNotFound | AccessDenied>
  readonly getMyTasks: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<OwnerTasks, BatchNotFound | ParticipantNotFound | AccessDenied>
}

export const makeAttentionMethods = (deps: EntryDeps): AttentionMethods => {
  const { withDb } = deps

  /** the caller's own participant row behind the batch door, or the refusals */
  const myMembership = Effect.fn('Assessment.myMembership')(function* (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) {
    const batch = yield* oneBatch(tenantId, batchId)
    if (!batch) return yield* new BatchNotFound()
    yield* deps.requireBatchVisible(tenantId, batchId, as)
    const membership = yield* participantRowByUser(tenantId, batchId, as.userId)
    if (membership === null) return yield* new ParticipantNotFound()
    return membership
  })

  const markMyEntryRead: AttentionMethods['markMyEntryRead'] = Effect.fn(
    'Assessment.markMyEntryRead',
  )(function* (tenantId, batchId, entryId, as) {
    return yield* withDb(
      Effect.gen(function* () {
        const membership = yield* myMembership(tenantId, batchId, as)
        // Reading is not a business act: no phase gate, no updatedAt, no
        // announcement. Only the reader's own claim is touched, and an id
        // that is not one of theirs answers the same as one that is, so
        // the answer says nothing about somebody else's claims.
        yield* markOwnEntryRead({ tenantId, batchId, entryId, participantId: membership.id })
        return { ok: true as const }
      }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  })

  const markMyEntriesReadNow: AttentionMethods['markMyEntriesRead'] = Effect.fn(
    'Assessment.markMyEntriesRead',
  )(function* (tenantId, batchId, as) {
    return yield* withDb(
      Effect.gen(function* () {
        const membership = yield* myMembership(tenantId, batchId, as)
        yield* markMyEntriesRead({ tenantId, batchId, participantId: membership.id })
        return { ok: true as const }
      }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  })

  const getMyTasks: AttentionMethods['getMyTasks'] = Effect.fn('Assessment.getMyTasks')(
    function* (tenantId, batchId, as) {
      return yield* withDb(
        Effect.gen(function* () {
          const membership = yield* myMembership(tenantId, batchId, as)
          const mine = { tenantId, batchId, participantId: membership.id }
          const unreadEntryIds = yield* unreadEntryIdsOf(mine)
          // a member taken off the roster has nothing left to do here: their
          // history stays readable, not actionable
          if (membership.status !== 'active') return { unreadEntryIds, actions: [], drafts: [] }
          const actions = yield* myActionRowsOf(mine)
          const names = new Map(
            (yield* claimNamesOf(
              tenantId,
              actions.map((row) => row.entryId),
              'current',
            )).map((claim) => [claim.entryId, claim.name]),
          )
          // every row is about the reader's own claims: the membership was
          // looked up by them
          const veiled = yield* veiledFor(deps.phaseOpens, {
            tenantId,
            batchId,
            subjectUserId: as.userId,
            readerUserId: as.userId,
          })
          return {
            unreadEntryIds,
            actions: actions.map((row) => ({
              kind: row.kind,
              entryId: row.entryId,
              itemId: row.itemId,
              itemTitle: row.itemTitle,
              name: names.get(row.entryId) ?? [],
              at: row.at,
              who: unnamedUnlessOwn(veiled, as.userId, { actorId: row.whoId, actorName: row.who })
                .actorName,
              summary: row.summary,
              dueAt: row.dueAt,
            })),
            drafts: (yield* myDraftRowsOf(mine)).map((row) => ({
              entryId: row.entryId,
              itemId: row.itemId,
              itemTitle: row.itemTitle,
              name: lineOf(identityPartsOf(row)),
              savedAt: row.savedAt,
              missing: requiredOf(row.asks, row).missing.length,
            })),
          }
        }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )
    },
  )

  return { markMyEntryRead, markMyEntriesRead: markMyEntriesReadNow, getMyTasks }
}
