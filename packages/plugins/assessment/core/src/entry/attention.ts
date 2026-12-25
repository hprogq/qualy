import { Effect } from 'effect'
import type { QueryFailed } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { BatchNotFound, ParticipantNotFound } from '../errors.ts'
import { unnamedUnlessOwn, reviewersVeiled as veiledFor } from '../review/veil.ts'
import { participantRowByUser } from '../scoring/db.ts'
import { myActionRowsOf } from './activity-db.ts'
import { markMyEntryRead as markOwnEntryRead, unreadEntryIdsOf } from './attention-db.ts'
import type { EntryDeps } from './deps.ts'

// What is new or waiting for whoever filed.

export interface AttentionMethods {
  readonly markMyEntryRead: (
    tenantId: string,
    batchId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<{ ok: true }, BatchNotFound | ParticipantNotFound | AccessDenied>
  readonly getMyEntrySummary: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      unreadEntryIds: readonly string[]
      actions: readonly {
        kind: 'supplement' | 'revision'
        entryId: string
        itemId: string
        itemTitle: string
        at: string
        who: string | null
        summary: string | null
        dueAt: string | null
      }[]
    },
    BatchNotFound | ParticipantNotFound | AccessDenied
  >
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

  const getMyEntrySummary: AttentionMethods['getMyEntrySummary'] = Effect.fn(
    'Assessment.getMyEntrySummary',
  )(function* (tenantId, batchId, as) {
    return yield* withDb(
      Effect.gen(function* () {
        const membership = yield* myMembership(tenantId, batchId, as)
        const unread = yield* unreadEntryIdsOf({ tenantId, batchId, participantId: membership.id })
        // every row is something to do, and a member taken off the roster has
        // nothing left to do here: their history stays readable, not actionable
        const actions =
          membership.status === 'active'
            ? yield* myActionRowsOf({
                tenantId,
                batchId,
                participantId: membership.id,
              })
            : []
        // every row is about the reader's own claims: the membership was
        // looked up by them
        const veiled = yield* veiledFor(deps.phaseOpens, {
          tenantId,
          batchId,
          subjectUserId: as.userId,
          readerUserId: as.userId,
        })
        return {
          unreadEntryIds: unread,
          actions: actions.map((row) => ({
            kind: row.kind,
            entryId: row.entryId,
            itemId: row.itemId,
            itemTitle: row.itemTitle,
            at: row.at,
            who: unnamedUnlessOwn(veiled, as.userId, { actorId: row.whoId, actorName: row.who })
              .actorName,
            summary: row.summary,
            dueAt: row.dueAt,
          })),
        }
      }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  })

  return {
    markMyEntryRead,

    getMyEntrySummary,
  }
}
