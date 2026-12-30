import { Clock, Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { BadRequest, cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BatchAuthority } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import { userActivityRows } from '../entry/activity-db.ts'
import { resubmissionsOf, suppliedBy, type SuppliedPiece } from '../entry/activity-detail-db.ts'
import type { ActivityAbout, ActivityKind, Perspective } from '../entry/activity-kinds.ts'
import type { OwnerTasks } from '../entry/attention.ts'
import { claimNamesOf } from '../entry/naming-db.ts'
import type { LinePart } from '../entry/identity.ts'
import type { EntryMethods } from '../entry/service.ts'
import { BatchNotFound } from '../errors.ts'
import type { PhaseGates } from '../phase/gates.ts'
import { judgedToday, reviewerDeskOf } from '../review/desk-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'

// One person's own view of a round: what waits for them in it, and what has
// happened. How much waits in each of their rounds is told where they are all
// listed (rounds.ts).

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
  /** the user's own story in the round, newest first, or the part of it asked for */
  readonly listMyActivity: (
    tenantId: string,
    batchId: string,
    asked: ActivityQuery,
    as: Principal,
  ) => Effect.Effect<ActivityPage, BatchNotFound | BadRequest>
}

export const makeStandingMethods = (
  { withDb }: ServiceContext,
  { deskStandingOf }: BatchAuthority,
  { reviewGate }: PhaseGates,
  entryMethods: EntryMethods,
): StandingMethods => {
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
