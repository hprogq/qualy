import { Effect, Result } from 'effect'
import type { AuthorizationScope, Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { AccessReading } from '../access/reading.ts'
import {
  type AccountReading,
  participantOf,
  staffReachesParticipant,
} from '../entry/participant-db.ts'
import { BatchNotFound, BatchReadOnly, ParticipantNotFound } from '../errors.ts'
import { participantIdsWithin } from '../roster/db.ts'
import { participantRowByUser } from '../scoring/db.ts'
import { BATCH_MANAGE, rosterReachOf } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { lockBatch, lockTenant, oneBatch } from './db.ts'
import { batchVisibleTo } from './visibility.ts'

// Who may see a round, who may run it, and whose accounts somebody may open in
// it. Every method of this domain asks here before it does anything.

export const REDETERMINE = 'assessment.entry.redetermine'

export const READ_ALL = 'assessment.entry.read-all'

const RECORD = 'assessment.entry.record'

/**
 * The powers that read a participant's whole account and every claim they
 * submitted with no task in hand (ruling of 2026-09-29): viewing all claims,
 * and re-determining, which cannot re-make a result without reading what it
 * was made from. Judging, re-examining and recording read only what their own
 * task puts in front of them.
 */
export const WHOLE_READING_CODES: readonly string[] = [READ_ALL, REDETERMINE]

/**
 * Who reads the results roster, the people they may open: the whole
 * readings, and recording, which opens an account's administrative claims
 * (assessment-design §30 #12).
 */
export const ACCOUNT_ROSTER_CODES: readonly string[] = [...WHOLE_READING_CODES, RECORD]

/**
 * Who reads the record page's roster: whoever may record on it, and nobody
 * a reading power alone lets in - a roster of people to record on, shown to
 * somebody who may not record, reads as a power they do not have (ruling of
 * 2026-09-29).
 */
export const RECORD_ROSTER_CODES: readonly string[] = [RECORD]

/** holding the batch permission anywhere, which is what building a round needs */
export const runsRounds = (held: AuthorizationScope) => held.tenantWide || held.anchors.length > 0

export const makeBatchAuthority = (
  { withDb, rbac }: ServiceContext,
  { batchAuthority }: AccessReading,
) => {
  /**
   * Manage authority over every living scope node. A dangling row defines
   * nobody, so it anchors no requirement; if none survive, the fallback is
   * holding the permission at all rather than opening the batch wide.
   */
  /**
   * What this person may see of the batches: everything they administer, plus
   * everything they are actually in.
   *
   * Taking part is not a permission - a student holds none of these codes and
   * still has a round of their own to look at - so it is answered by the
   * roster and the accepted staff rather than by the authorization scope.
   */
  const viewerOf = (as: Principal) =>
    Effect.map(rbac.listAuthorizedScope(as, BATCH_MANAGE), (held) => ({ held, userId: as.userId }))

  const requireBatchVisible = Effect.fn('Assessment.requireBatchVisible')(function* (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) {
    const visible = yield* dieQuery(withDb(batchVisibleTo(tenantId, batchId, yield* viewerOf(as))))
    if (!visible) return yield* new AccessDenied({ reason: 'cannot see this batch' })
  })

  /**
   * The same door for the reads every screen of a batch opens with - the
   * batch itself and the reader's desk on it - where a batch the reader
   * cannot see answers exactly as one that is not there (§32.96): knowing
   * an id is not being told that the round behind it exists.
   */
  const requireBatchSeen = Effect.fn('Assessment.requireBatchSeen')(function* (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) {
    const visible = yield* dieQuery(withDb(batchVisibleTo(tenantId, batchId, yield* viewerOf(as))))
    if (!visible) return yield* new BatchNotFound()
  })

  // the one roster-reach predicate, shared with the configuration-access
  // face other plugins consume - two spellings of "who manages this round"
  // is exactly the drift that made the halves disagree once already
  const requireRosterReach = rosterReachOf(rbac, withDb)

  /** administering who may work on a batch is administering the batch */
  const requireBatchAdministration = (tenantId: string, batchId: string, as: Principal) =>
    Effect.gen(function* () {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return yield* new BatchNotFound()
      yield* requireRosterReach(as, tenantId, batchId)
    })

  /**
   * Whether the caller runs rounds anywhere at all, with where: the question
   * the create button, the new-batch form's options and the template list
   * all ask. Where exactly is answered where it matters - every unit a new
   * batch faces is checked on its own, and applying a template is a plan
   * write on one batch - so any reach is enough here. Writing a template is
   * a different question (templatePermission).
   */
  const roundsHeld = (as: Principal) =>
    Effect.flatMap(rbac.listAuthorizedScope(as, BATCH_MANAGE), (held) =>
      runsRounds(held)
        ? Effect.succeed(held)
        : Effect.fail(new AccessDenied({ reason: 'cannot manage assessment batches' })),
    )

  const lockManagedBatch = (tenantId: string, batchId: string, as: Principal) =>
    Effect.gen(function* () {
      const locked = yield* lockBatch(tenantId, batchId, as)
      if (!locked) return yield* new BatchNotFound()
      // Administrative writes share the tenant lock with changes to units,
      // roles and appointments. Recheck the whole batch's reach only after
      // acquiring both locks. The batch comes first: an existing write may
      // hold it while inserting a row that needs a tenant key-share lock,
      // so taking the tenant first would let each wait on the other.
      yield* lockTenant(tenantId)
      yield* requireRosterReach(as, tenantId, batchId)
      return locked
    })

  const rosterWriteGuards = (tenantId: string, batchId: string, as: Principal) =>
    Effect.gen(function* () {
      const locked = yield* lockManagedBatch(tenantId, batchId, as)
      // A draft's roster is exactly what a draft is for. It is drawn when the
      // batch is created (§32.45), and the point of the gap before the first
      // stage is scheduled is that somebody can check it - add the person the
      // import missed, take out the one who transferred out, and start from
      // zero if the import found nobody. Only an archived round is closed.
      if (locked.status === 'archived') return yield* new BatchReadOnly()
      return locked
    })

  /**
   * How much of a roster this reader reads: all of it when they administer
   * it; otherwise the people the named authorities they hold in this round
   * cover, intersected in sql; and nothing, refused, when they hold none of
   * them. Undefined is "all of it".
   *
   * Which authorities is the page's question, not this one's: the results
   * roster is read by whoever may open an account (ACCOUNT_ROSTER_CODES),
   * the record page's by whoever may record (RECORD_ROSTER_CODES) - two
   * lists that used to be one, which let a power to re-determine read the
   * roster of people to record on (ruling of 2026-09-29).
   */
  const rosterReadingOf = (
    tenantId: string,
    batchId: string,
    as: Principal,
    readingCodes: readonly string[],
  ) =>
    Effect.gen(function* () {
      const roster = yield* Effect.result(requireRosterReach(as, tenantId, batchId))
      if (Result.isSuccess(roster)) return undefined
      const authority = yield* batchAuthority(tenantId, batchId, as.userId)
      const codes = readingCodes.filter((code) => authority.has(code))
      if (codes.length === 0) return yield* roster.failure
      return { userId: as.userId, permissionCode: codes }
    })

  /**
   * Whom this reader may record on: recording authority accepted by the
   * batch, over the people it covers, and nothing else - administering the
   * roster or re-determining over it adds nobody an administrative finding
   * would reach. Refused where they may record on nobody.
   */
  const recordingReachOf = (tenantId: string, batchId: string, as: Principal) =>
    Effect.gen(function* () {
      const authority = yield* batchAuthority(tenantId, batchId, as.userId)
      if (!authority.has(RECORD)) {
        return yield* new AccessDenied({ reason: 'cannot record in this batch' })
      }
      return { userId: as.userId, permissionCode: RECORD }
    })

  /**
   * Who may open one participant, and how much of them they read.
   *
   * The same people the results roster lists (rosterReadingOf over
   * ACCOUNT_ROSTER_CODES), so nobody is listed who cannot then be opened:
   * whoever administers the roster, and whoever may view all claims,
   * re-determine or record over this participant in this round.
   * Administering, viewing all claims and re-determining read the whole
   * account and every claim handed in (ruling of 2026-09-29; re-determining
   * since 2026-09-25 #33, the power to change a result carrying the reading
   * it takes). Recording reads the account alone - every line and amount,
   * the total is the account's (2026-09-28, assessment-design §30 #12) - and
   * none of the claims: listing them has no task behind it, and recording
   * is a power to write (ruling of 2026-09-29), so the claims are refused
   * and no line names one. A whole reading wins where both cover the
   * person. An id naming nobody and an id out of reach get the same
   * refusal.
   */
  const requireAccountReach = (
    as: Principal,
    tenantId: string,
    batchId: string,
    participantId: string,
  ): Effect.Effect<AccountReading, AccessDenied> =>
    Effect.gen(function* () {
      const roster = yield* Effect.result(requireRosterReach(as, tenantId, batchId))
      if (Result.isSuccess(roster)) return 'whole' as const
      const participant = yield* dieQuery(withDb(participantOf(tenantId, batchId, participantId)))
      if (participant === null) return yield* roster.failure
      const covers = (permissionCode: string | readonly string[]) =>
        dieQuery(
          withDb(
            staffReachesParticipant({
              tenantId,
              batchId,
              userId: as.userId,
              permissionCode,
              participant,
            }),
          ),
        )
      if (yield* covers(WHOLE_READING_CODES)) return 'whole' as const
      if (yield* covers(RECORD)) return 'account' as const
      return yield* roster.failure
    })

  /** the same door, asked of a page of people in one statement */
  const requireAccountsReach = (
    as: Principal,
    tenantId: string,
    batchId: string,
    participantIds: readonly string[],
  ): Effect.Effect<void, AccessDenied | ParticipantNotFound> =>
    Effect.gen(function* () {
      const roster = yield* Effect.result(requireRosterReach(as, tenantId, batchId))
      const reach = Result.isSuccess(roster)
        ? undefined
        : { userId: as.userId, permissionCode: ACCOUNT_ROSTER_CODES }
      const found = yield* dieQuery(
        withDb(participantIdsWithin(tenantId, batchId, participantIds, reach)),
      )
      if (found.length === new Set(participantIds).size) return
      // an administrator is told the id names nobody here; anybody else is
      // told nothing a guessed id could learn from
      return yield* Result.isSuccess(roster) ? new ParticipantNotFound() : roster.failure
    })

  /**
   * Reading one batch, for whoever it is: its administrators, and the people
   * in it. Anything beyond reading still asks for the permission.
   */
  /** who the reader is on this batch, for the desk endpoints (§32.73) */
  const deskStandingOf = Effect.fn('Assessment.deskStandingOf')(function* (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (!batch) return yield* new BatchNotFound()
    yield* requireBatchSeen(tenantId, batchId, as)
    const membership = yield* dieQuery(withDb(participantRowByUser(tenantId, batchId, as.userId)))
    const authority = yield* batchAuthority(tenantId, batchId, as.userId)
    return { membership, review: authority.has('assessment.review.process') }
  })

  return {
    viewerOf,
    requireBatchVisible,
    requireBatchSeen,
    requireRosterReach,
    requireBatchAdministration,
    roundsHeld,
    lockManagedBatch,
    rosterWriteGuards,
    rosterReadingOf,
    recordingReachOf,
    requireAccountReach,
    requireAccountsReach,
    deskStandingOf,
  }
}

export type BatchAuthority = ReturnType<typeof makeBatchAuthority>
