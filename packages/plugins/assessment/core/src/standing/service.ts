import { Clock, Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { BadRequest, cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { AccessReading } from '../access/reading.ts'
import { MAX_RUNNING_BATCH_CARDS } from '../api/batches.ts'
import type { BatchAuthority } from '../batch/authority.ts'
import type { BatchCardRow, BatchCards } from '../batch/cards.ts'
import { type BatchRow, oneBatch } from '../batch/db.ts'
import { activeBatchesVisibleByIds, runningBatchesVisibleTo } from '../batch/listing-db.ts'
import { userActivityRows } from '../entry/activity-db.ts'
import { resubmissionsOf, suppliedBy, type SuppliedPiece } from '../entry/activity-detail-db.ts'
import type { ActivityAbout, ActivityKind, Perspective } from '../entry/activity-kinds.ts'
import type { OwnerTasks } from '../entry/attention.ts'
import {
  entryCountsByBatchOf,
  openAskCountsByBatchOf,
  participatingBatchIdsOf,
  reconsideredCountsByBatchOf,
  unfinishedItemsByBatchOf,
} from '../entry/attention-db.ts'
import { claimNamesOf } from '../entry/naming-db.ts'
import { participantOf } from '../entry/participant-db.ts'
import { questionFactsOf, submitRouteRefusal } from '../entry/question-facts.ts'
import type { LinePart } from '../entry/identity.ts'
import type { EntryMethods } from '../entry/service.ts'
import { BatchNotFound } from '../errors.ts'
import { opensTo } from '../item/channels.ts'
import { activeItemChannelsOf } from '../item/db.ts'
import { listPhaseRows, phaseScopes } from '../phase/db.ts'
import { effectiveState } from '../phase/engine/queue.ts'
import type { EpochMillis, PhaseSnapshot } from '../phase/engine/types.ts'
import { gateAllows } from '../phase/gate.ts'
import type { PhaseGates } from '../phase/gates.ts'
import { toSnapshots } from '../phase/plan.ts'
import { effectivePhaseIndex } from '../phase/standing.ts'
import { judgedToday, reviewerDeskOf } from '../review/desk-db.ts'
import { reviewsWaitingByBatchOf } from '../review/waiting-db.ts'
import { activeParticipantByUser } from '../roster/db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'

// One person's own view of their rounds: what is open to them, what waits for
// them, and what has happened.

/**
 * What one reader has to do in each round under way.
 *
 * The cross-round form of the reviewer branch of `MyOverview`, and it must
 * agree with it: both say what is waiting for this person in a round, and
 * two endpoints that disagreed about that would be read as the round
 * changing under the reader. Either half is null for somebody the half is
 * not about - `reviewsWaiting` for one who does not judge in that round,
 * `myEntries` for one who is not on its roster - because "not your job" and
 * "your job, nothing pending" are different facts, and only the first one
 * means the line has nothing to say.
 */
export interface MyStanding {
  readonly items: readonly {
    readonly batchId: string
    readonly myEntries: MyFilings | null
    readonly reviewsWaiting: number | null
  }[]
  readonly running: {
    readonly items: readonly BatchCardRow[]
    readonly hasMore: boolean
  }
}

/**
 * A participant's own filings in one round, each counted once under what it
 * is waiting for. `submitted` is what is with the reviewers; a filing whose
 * round has paused to ask its author for more is `toAnswer` instead, since
 * it waits on them. Withdrawn-for-good (voided) filings are not counted.
 */
export interface MyFilings {
  readonly toAnswer: number
  readonly toFix: number
  readonly draft: number
  readonly rejected: number
  readonly submitted: number
  readonly approved: number
  /**
   * whether a new filing can be started now, at a later stage, or not again;
   * `unreachable` when the stage in hand opens questions to this person and
   * every one of them has an ordinary route that finds them nowhere
   */
  readonly filing: 'open' | 'upcoming' | 'closed' | 'unreachable'
  /**
   * whether at least one draft, and at least one claim sent back, can be
   * edited and submitted by its owner now - asked the way the write path
   * asks it, item by item, which starting a new filing does not answer
   */
  readonly continuable: { readonly draft: boolean; readonly toFix: boolean }
}

/** what a step is called: the administrator's name for it, or who holds it where */
interface StepName {
  readonly label: string | null
  readonly nodeName: string | null
  readonly roleNames: readonly string[]
}

export interface MyOverview {
  readonly participant: OwnerTasks | null
  readonly reviewer: {
    /** claims standing in this reviewer's queue right now, over every step */
    readonly pendingCount: number
    /** the queue, one line for each step it is held at, the longest waiting first */
    readonly steps: readonly {
      readonly step: StepName
      readonly count: number
      /** the questions with most waiting, and how many questions there are */
      readonly items: readonly { readonly title: string; readonly count: number }[]
      readonly itemCount: number
      readonly waitingSince: number
    }[]
    /** the asks of theirs that have come back answered */
    readonly answered: readonly {
      readonly step: StepName
      readonly count: number
      readonly claims: readonly {
        readonly who: string | null
        readonly itemTitle: string
        readonly name: readonly LinePart[]
      }[]
    }[]
    /** decisions and asks they have made since the round's midnight */
    readonly judgedToday: number
  } | null
}

export interface ActivityItem {
  readonly id: string
  readonly perspective: Perspective
  readonly kind: ActivityKind
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  /** whose claim it is, on rows about somebody else's */
  readonly subjectName: string | null
  readonly instanceId: string | null
  readonly name: readonly LinePart[]
  readonly reason: string | null
  readonly comment: string | null
  readonly dueAt: string | null
  /** a claim handed in again: the fields it now answers differently; null for its first time */
  readonly changed: readonly string[] | null
  /** what came back for an ask, in the order it was asked for */
  readonly answer: readonly SuppliedPiece[]
  readonly at: string
}

export interface ActivityPage {
  readonly items: readonly ActivityItem[]
  readonly nextCursor: string | null
}

export interface ActivityQuery {
  readonly cursor?: string
  readonly limit?: string
  readonly perspective?: Perspective
  readonly about?: ActivityAbout
  readonly itemId?: string
  readonly since?: number
  readonly latest?: 'claim'
}

export interface StandingMethods {
  /**
   * The user's desk on this batch (§32.73): one branch per standing they
   * hold, absent branches null. Being nobody here is not an error.
   */
  readonly getMyOverview: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<MyOverview, BatchNotFound | AccessDenied>
  /**
   * The same question as `getMyOverview`'s reviewer branch, asked of every
   * round under way at once: what is waiting for this reader where.
   */
  readonly listMyStanding: (
    tenantId: string,
    as: Principal,
    pageBatchIds?: readonly string[],
  ) => Effect.Effect<MyStanding>
  /** the user's own story in the round, newest first, or the part of it asked for */
  readonly listMyActivity: (
    tenantId: string,
    batchId: string,
    asked: ActivityQuery,
    as: Principal,
  ) => Effect.Effect<ActivityPage, BatchNotFound | BadRequest>
}

export const makeStandingMethods = (
  { withDb, itemTypes }: ServiceContext,
  { batchAuthority }: AccessReading,
  { viewerOf, deskStandingOf }: BatchAuthority,
  { reviewGate }: PhaseGates,
  { batchesWithStanding }: BatchCards,
  entryMethods: EntryMethods,
): StandingMethods => {
  /**
   * Whether this participant can start a filing in the round now, will be
   * able to at a later stage, or has missed it.
   *
   * "Open" is a create that would go through: the stage in hand admits this
   * participant at some question they could file themselves - live, open to
   * participants, filed rather than granted - which is what `createEntry`
   * asks of one question. "Upcoming" is a stage not yet reached whose gate
   * would admit this participant, not merely one that opens filing to
   * somebody. Stages already behind the round count for nothing, including
   * the ones before an archive a reopening has not yet reached past.
   *
   * "Unreachable" is a stage in hand that admits this participant at some
   * question, where every such question's ordinary route finds nowhere to
   * stand for them: the claim would be refused at submission and is not
   * offered (§32.93③), so there is nothing to start - and no stage to come
   * mends a route, so it is said instead of any of the three.
   */
  const filingOf = (
    tenantId: string,
    batch: BatchRow,
    participant: {
      readonly id: string
      readonly anchorLineage: readonly { readonly nodeTypeId: string }[]
    },
    now: EpochMillis,
  ) =>
    Effect.gen(function* () {
      const participantId = participant.id
      const plan = toSnapshots(yield* listPhaseRows(tenantId, batch.id))
      const admitting = (
        phase: PhaseSnapshot,
        scopes: { items: ReadonlySet<string>; participants: ReadonlySet<string> },
        itemId: string | undefined,
      ) =>
        gateAllows({
          code: 'assessment.entry.create',
          profile: phase.permissionProfile,
          itemScope: scopes.items,
          participantScope: scopes.participants,
          ctx: { participantId, ...(itemId === undefined ? {} : { itemId }) },
        }).allowed
      const here = yield* effectivePhaseIndex(tenantId, batch, plan, now)
      if (here !== null) {
        const phase = plan[here]!
        const scopes = yield* phaseScopes(tenantId, phase.id)
        const fileable = (yield* activeItemChannelsOf(tenantId, batch.id)).filter(
          (item) =>
            itemTypes.get(item.itemType)?.interaction !== 'derived' &&
            opensTo(item.entryChannels, 'participant'),
        )
        const admitted = fileable.filter((item) => admitting(phase, scopes, item.itemId))
        if (admitted.length > 0) {
          const questions = yield* questionFactsOf(
            tenantId,
            admitted.map((item) => item.itemId),
          )
          const reached = admitted.some((item) => {
            const question = questions.get(item.itemId)
            return (
              question === undefined ||
              submitRouteRefusal(question, participant.anchorLineage) === null
            )
          })
          return reached ? ('open' as const) : ('unreachable' as const)
        }
      }
      // what the clock has reached, whether or not the round is in service:
      // everything after it is still to come
      const ahead = plan.slice(effectiveState(plan, now).index + 1)
      for (const phase of ahead) {
        if (!phase.permissionProfile.includes('assessment.entry.create')) continue
        const scopes = yield* phaseScopes(tenantId, phase.id)
        // a stage's questions may still be taking shape; who it admits is
        // already decided
        const [anyItem] = scopes.items
        if (admitting(phase, scopes, anyItem)) return 'upcoming' as const
      }
      return 'closed' as const
    })

  /**
   * The reviewer's half of the desk.
   *
   * What waits in the queue is what the queue shows: while the phase keeps
   * judging closed the queue is empty, and so are the steps. The answered
   * asks stay, because reading them is not judging.
   */
  const reviewerOf = Effect.fn('Assessment.reviewerOverview')(function* (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) {
    const mine = { tenantId, batchId, userId: as.userId }
    const now = yield* Clock.currentTimeMillis
    const open = (yield* reviewGate(tenantId, batchId)).allowed
    return yield* dieQuery(
      withDb(
        Effect.gen(function* () {
          const desk = yield* reviewerDeskOf(mine)
          const batch = (yield* oneBatch(tenantId, batchId))!
          const steps = open ? desk.steps : []
          const names = new Map(
            (yield* claimNamesOf(
              tenantId,
              desk.answered.flatMap((group) => group.claims.map((claim) => claim.entryId)),
              'submitted',
            )).map((row) => [row.entryId, row]),
          )
          return {
            pendingCount: steps.reduce((sum, step) => sum + step.count, 0),
            steps,
            answered: desk.answered.map((group) => ({
              ...group,
              claims: group.claims.flatMap(({ who, entryId }) => {
                const claim = names.get(entryId)
                return claim === undefined
                  ? []
                  : [{ who, itemTitle: claim.itemTitle, name: claim.name }]
              }),
            })),
            judgedToday: yield* judgedToday({ ...mine, now, zone: batch.timezone }),
          }
        }),
      ),
    )
  })

  return {
    getMyOverview: Effect.fn('Assessment.getMyOverview')(function* (
      tenantId: string,
      batchId: string,
      as: Principal,
    ) {
      const standing = yield* deskStandingOf(tenantId, batchId, as)
      // the participant branch cannot miss its membership here, so its
      // not-found is a programming error, not an answer
      const participant =
        standing.membership === null
          ? null
          : yield* entryMethods
              .getMyTasks(tenantId, batchId, as)
              .pipe(Effect.catchTag('ASSESSMENT_PARTICIPANT_NOT_FOUND', (e) => Effect.die(e)))
      return {
        participant,
        reviewer: standing.review ? yield* reviewerOf(tenantId, batchId, as) : null,
      }
    }),

    listMyStanding: Effect.fn('Assessment.listMyStanding')(function* (
      tenantId: string,
      as: Principal,
      pageBatchIds: readonly string[] = [],
    ) {
      const viewer = yield* viewerOf(as)
      const now = yield* Clock.currentTimeMillis
      // Fetch one sentinel row beyond the card cap so both the expensive
      // standing calculation and the response stay bounded while `hasMore`
      // remains truthful.
      const candidates = yield* dieQuery(
        withDb(runningBatchesVisibleTo(tenantId, viewer, now, MAX_RUNNING_BATCH_CARDS + 1)),
      )
      const requested = yield* dieQuery(
        withDb(activeBatchesVisibleByIds(tenantId, viewer, pageBatchIds)),
      )
      const rows = new Map(
        [...candidates, ...requested].map((batch) => [batch.id, batch] as const),
      ).values()
      const projected = yield* batchesWithStanding(tenantId, [...rows], now)
      const candidateIds = new Set(candidates.map((batch) => batch.id))
      const allRunning = projected.filter(
        (batch) => candidateIds.has(batch.id) && batch.currentPhaseId !== null,
      )
      const running = {
        items: allRunning.slice(0, MAX_RUNNING_BATCH_CARDS),
        hasMore: allRunning.length > MAX_RUNNING_BATCH_CARDS,
      }
      const activeBatches = projected.filter(
        (batch) =>
          pageBatchIds.includes(batch.id) ||
          running.items.some((running) => running.id === batch.id),
      )
      const batchIds = activeBatches.map((batch) => batch.id)
      if (batchIds.length === 0) return { items: [], running }
      const filings = yield* dieQuery(
        withDb(entryCountsByBatchOf({ tenantId, userId: as.userId, batchIds })),
      )
      // Every round asks rbac its own question, so the rounds ask at once:
      // in series a reader with a dozen rounds under way waited for a dozen
      // round trips to answer a card that shows one of them.
      const authorities = new Map(
        yield* Effect.forEach(
          batchIds,
          (batchId) =>
            Effect.map(
              batchAuthority(tenantId, batchId, as.userId),
              (held) => [batchId, held] as const,
            ),
          { concurrency: 8 },
        ),
      )
      // The queue is counted only where its reader judges: every card polls
      // this, and a participant with no queue anywhere used to pay for
      // counting every open round of every batch, only to have it dropped.
      const judging = batchIds.filter((batchId) =>
        authorities.get(batchId)?.has('assessment.review.process'),
      )
      const waiting = new Map(
        (judging.length === 0
          ? []
          : yield* dieQuery(
              withDb(reviewsWaitingByBatchOf({ tenantId, userId: as.userId, batchIds: judging })),
            )
        ).map((row) => [row.batchId, row.waiting]),
      )
      // by round and by the status the asked-about filing stands in
      const asks = new Map(
        (yield* dieQuery(
          withDb(openAskCountsByBatchOf({ tenantId, userId: as.userId, batchIds })),
        )).map((row) => [`${row.batchId}:${row.status}`, Number(row.total)]),
      )
      // settled filings an appeal or a reopening is reconsidering, the same way
      const reconsidered = new Map(
        (yield* dieQuery(
          withDb(reconsideredCountsByBatchOf({ tenantId, userId: as.userId, batchIds })),
        )).map((row) => [`${row.batchId}:${row.status}`, Number(row.total)]),
      )
      // the questions each round's drafts and claims sent back stand on
      const unfinished = new Map<
        string,
        { draft: Set<string>; toFix: Set<string>; timed: Set<string> }
      >()
      for (const row of yield* dieQuery(
        withDb(unfinishedItemsByBatchOf({ tenantId, userId: as.userId, batchIds })),
      )) {
        const held = unfinished.get(row.batchId) ?? {
          draft: new Set(),
          toFix: new Set(),
          timed: new Set(),
        }
        if (row.status === 'draft') held.draft.add(row.itemId)
        else held.toFix.add(row.itemId)
        if (row.timed) held.timed.add(row.itemId)
        unfinished.set(row.batchId, held)
      }
      type Counts = Omit<MyFilings, 'filing' | 'continuable'>
      const none: Counts = {
        toAnswer: 0,
        toFix: 0,
        draft: 0,
        rejected: 0,
        submitted: 0,
        approved: 0,
      }
      const mine = new Map<string, Counts>()
      for (const row of filings) {
        const counts = { ...(mine.get(row.batchId) ?? none) }
        // A filing whose round is asking its author for more is counted as
        // waiting on them, whatever status it stands in: an appealed claim
        // keeps its approval or refusal while its round runs (§32.21), and
        // its ask is as much the author's to answer as a first round's.
        const asked = asks.get(`${row.batchId}:${row.status}`) ?? 0
        // A settled filing under appeal is neither a refusal to act on nor a
        // result: its round is running and its outcome is out of the
        // author's hands, so it is counted with what is under review.
        const reconsidering = reconsidered.get(`${row.batchId}:${row.status}`) ?? 0
        const total = Number(row.total) - asked - reconsidering
        counts.toAnswer += asked
        counts.submitted += reconsidering
        // A refusal is its own count, not folded into 'to fix' (§32.65): it
        // has its own next steps.
        if (row.status === 'needs_revision') counts.toFix = total
        if (row.status === 'draft') counts.draft = total
        if (row.status === 'rejected') counts.rejected = total
        if (row.status === 'approved') counts.approved = total
        if (row.status === 'in_review') counts.submitted += total
        mine.set(row.batchId, counts)
      }
      // Whether the line is drawn at all is the batch's own authority to
      // answer, not the count: a judge who is caught up holds the standing
      // still, and the count alone cannot tell that from not judging here.
      // Asked per round, as the round's own desk asks it.
      const taking = new Set(
        yield* dieQuery(withDb(participatingBatchIdsOf({ tenantId, userId: as.userId, batchIds }))),
      )
      const filingFor = Effect.fn(function* (batchId: string) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        const participant = yield* dieQuery(
          withDb(activeParticipantByUser(tenantId, batchId, as.userId)),
        )
        // where they stand, which is what a route finds them by
        const anchored =
          participant === null
            ? null
            : yield* dieQuery(withDb(participantOf(tenantId, batchId, participant.id)))
        if (!batch || participant === null || anchored === null) {
          return { filing: 'closed' as const, continuable: { draft: false, toFix: false } }
        }
        // Starting a new filing and getting on with one already begun are
        // different questions: a stage may open editing and submitting
        // without opening new filings, or open them for some questions
        // only. So what is left unfinished is asked the way its own write
        // would ask it, question by question.
        const held = unfinished.get(batchId)
        const open =
          held === undefined
            ? null
            : yield* entryMethods.itemsOwnerMayContinue(
                tenantId,
                batchId,
                participant.id,
                { draft: [...held.draft], toFix: [...held.toFix], timed: [...held.timed] },
                as,
              )
        return {
          filing: yield* dieQuery(withDb(filingOf(tenantId, batch, anchored, now))),
          continuable: {
            draft: open !== null && open.draft.size > 0,
            toFix: open !== null && open.toFix.size > 0,
          },
        }
      })
      const items = yield* Effect.forEach(
        batchIds,
        Effect.fn(function* (batchId: string) {
          const authority = authorities.get(batchId) ?? new Set<string>()
          return {
            batchId,
            myEntries: taking.has(batchId)
              ? { ...(mine.get(batchId) ?? none), ...(yield* filingFor(batchId)) }
              : null,
            // the queue's own count, so under the queue's own gate
            reviewsWaiting: authority.has('assessment.review.process')
              ? (yield* reviewGate(tenantId, batchId)).allowed
                ? (waiting.get(batchId) ?? 0)
                : 0
              : null,
          }
        }),
        { concurrency: 8 },
      )
      return { items, running }
    }),

    listMyActivity: Effect.fn('Assessment.listMyActivity')(function* (
      tenantId: string,
      batchId: string,
      asked: ActivityQuery,
      as: Principal,
    ) {
      const { cursor, limit: size, latest, ...filter } = asked
      const fingerprint = `my-activity:${batchId}:${as.userId}:${JSON.stringify([
        filter.perspective,
        filter.about,
        filter.itemId,
        filter.since,
        latest,
      ])}`
      const after = readQueryCursor(cursor, fingerprint, ['timestamp', 'text', 'uuid'])
      if (after === null) return yield* cursorUnusable()
      const limit = pageSize(size, DEFAULT_PAGE_SIZE)
      const standing = yield* deskStandingOf(tenantId, batchId, as)
      const perspectives = (['participant', 'reviewer'] as const).filter(
        (one) =>
          (filter.perspective === undefined || filter.perspective === one) &&
          (one === 'participant' ? standing.membership !== null : standing.review),
      )
      return yield* dieQuery(
        withDb(
          Effect.gen(function* () {
            // one more than the page holds says whether there is another
            const read = yield* userActivityRows({
              tenantId,
              batchId,
              userId: as.userId,
              participantId: standing.membership?.id ?? null,
              perspectives,
              about: filter.about,
              itemId: filter.itemId,
              since: filter.since,
              latestOfClaim: latest === 'claim',
              ...(after === undefined ? {} : { after: [after[0]!, after[1]!, after[2]!] }),
              limit: limit + 1,
            })
            const rows = read.slice(0, limit)
            // the participant's own rows are named by their current work; the
            // reviewer's concern other people, and may only show what was
            // handed in
            const names = new Map<string, readonly LinePart[]>()
            for (const perspective of perspectives) {
              const claims = yield* claimNamesOf(
                tenantId,
                [
                  ...new Set(
                    rows.filter((row) => row.perspective === perspective).map((row) => row.entryId),
                  ),
                ],
                perspective === 'participant' ? 'current' : 'submitted',
              )
              for (const claim of claims) names.set(`${perspective}:${claim.entryId}`, claim.name)
            }
            const of = (kind: ActivityKind) =>
              rows.flatMap((row) =>
                row.perspective === 'participant' && row.kind === kind ? [row.id] : [],
              )
            const changes = yield* resubmissionsOf(tenantId, of('entry-submitted'))
            const answers = yield* suppliedBy(tenantId, of('supplement-submitted'))
            const last = rows.at(-1)
            return {
              items: rows.map((row): ActivityItem => ({
                id: row.id,
                perspective: row.perspective,
                kind: row.kind,
                entryId: row.entryId,
                itemId: row.itemId,
                itemTitle: row.itemTitle,
                subjectName: row.subjectName,
                instanceId: row.instanceId,
                name: names.get(`${row.perspective}:${row.entryId}`) ?? [],
                reason: row.reason,
                comment: row.comment,
                dueAt: row.dueAt,
                changed: changes.get(row.id) ?? null,
                answer: answers.get(row.id) ?? [],
                at: row.at,
              })),
              nextCursor:
                read.length > limit && last !== undefined
                  ? encodeQueryCursor(fingerprint, [...last.key])
                  : null,
            }
          }),
        ),
      )
    }),
  }
}
