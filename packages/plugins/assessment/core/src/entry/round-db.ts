import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, jsonb, ltree, msOf, uuids } from '../db/sql.ts'
import type { ResolvedPolicy, ReviewRoute } from '../review/chain.ts'
import type { PickedReason } from '../review/reasons.ts'

// The review rounds of an entry, as filing opens, moves and ends them.

/**
 * Moves a claim's round pointer from one round to another, and nothing else.
 *
 * Compare-and-set on the pointer, never on the status: the claim under a
 * round may read `in_review` (a first round) or keep the approval or refusal
 * it already had (a round reconsidering one, §32.21), and which of those it
 * is is not this write's business. `false` means the claim was not standing
 * on `from`.
 */
export const repointReviewRound = (input: {
  tenantId: string
  entryId: string
  from: string
  to: string | null
}) =>
  db
    .query((k) =>
      k
        .updateTable('Entry')
        .set({ currentReviewInstanceId: input.to, updatedAt: sql`now()` })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.entryId)
        .where('currentReviewInstanceId', '=', input.from)
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** the last word said against a claim, when it is waiting on its owner */
export interface RefusalRow {
  entryId: string
  kind: string
  /** the label picked off the batch's list, when the act took one */
  reason: string | null
  comment: string | null
  /** what the reviewer would write instead, for the owner to apply by hand */
  suggestedPayload: unknown
  actorName: string | null
  at: number
}

/**
 * Why a claim came back, for the person it came back to.
 *
 * Two different acts leave a claim in their hands and they are recorded in
 * two different places: a reviewer's rejection is an event of the round that
 * judged it, and an administrator sending it back because the question
 * changed is an event of the claim itself (§32.62), with no round at all.
 * A screen that showed only the first would leave the second as a status
 * word with no explanation anywhere near it.
 * Determining a claim anew as not recognised is told where the second is,
 * and it is the word that stands from then on.
 *
 * `distinct on` is how postgres says "the latest per claim" without a window
 * function and a wrapping select. The common table's columns are named apart
 * from ReviewEvent's properties where the entity naming would rename them
 * (docs/notes/kysely.md).
 */
export const latestRefusalOf = (tenantId: string, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed(new Map<string, RefusalRow>())
    : db
        .query((k) =>
          k
            .with('said', (q) =>
              q
                .selectFrom('ReviewEvent as re')
                .innerJoin('ReviewInstance as ri', (join) =>
                  join
                    .onRef('ri.tenantId', '=', 're.tenantId')
                    .onRef('ri.id', '=', 're.reviewInstanceId'),
                )
                .leftJoin('User as u', (join) =>
                  join.onRef('u.tenantId', '=', 're.tenantId').onRef('u.id', '=', 're.actorId'),
                )
                .select([
                  'ri.entryId as entryId',
                  're.kind as kind',
                  're.reason as reason',
                  're.comment as comment',
                  're.suggestedPayload as suggestion',
                  'u.displayName as actorName',
                  're.createdAt as saidAt',
                ])
                .where('re.tenantId', '=', tenantId)
                .where((eb) => eb('ri.entryId', '=', eb.fn.any(uuids(entryIds))))
                .where('re.kind', '=', 'rejected')
                .unionAll(
                  q
                    .selectFrom('EntryEvent as ee')
                    .leftJoin('User as u', (join) =>
                      join.onRef('u.tenantId', '=', 'ee.tenantId').onRef('u.id', '=', 'ee.actorId'),
                    )
                    .select([
                      'ee.entryId as entryId',
                      'ee.kind as kind',
                      'ee.reason as reason',
                      sql<string | null>`null::text`.as('comment'),
                      sql<Record<string, unknown> | null>`null::jsonb`.as('suggestion'),
                      'u.displayName as actorName',
                      'ee.createdAt as saidAt',
                    ])
                    .where('ee.tenantId', '=', tenantId)
                    .where((eb) => eb('ee.entryId', '=', eb.fn.any(uuids(entryIds))))
                    .where('ee.kind', 'in', [
                      'revision-required',
                      'returned-for-revision',
                      'revision-overdue',
                      // determined anew as not recognised: what it was
                      // refused for before that no longer says why
                      'approval-revoked',
                    ]),
                ),
            )
            .selectFrom('said')
            .distinctOn('said.entryId')
            .select([
              'said.entryId',
              'said.kind',
              'said.reason',
              'said.comment',
              'said.suggestion',
              'said.actorName',
              epoch('said.saidAt').as('atMs'),
            ])
            .orderBy('said.entryId')
            .orderBy('said.saidAt', 'desc')
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): [string, RefusalRow] => [
                  String(row.entryId),
                  {
                    entryId: String(row.entryId),
                    kind: String(row.kind),
                    reason: row.reason,
                    comment: row.comment,
                    suggestedPayload: row.suggestion ?? null,
                    actorName: row.actorName,
                    at: Number(row.atMs ?? 0),
                  },
                ]),
              ),
          ),
        )

export const nextRoundNo = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select((eb) => eb(eb.fn.coalesce(eb.fn.max('roundNo'), eb.lit(0)), '+', 1).as('next'))
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.next)))

/**
 * Whether a round of this claim is still running.
 *
 * Not `entries.current_review_instance_id`: that keeps pointing at the last
 * round after it ends, which is what lets a reader find the decision. Open
 * means the round row says so, the same two states the partial unique index
 * counts.
 */
export const hasOpenRound = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .where('state', 'in', ['active', 'blocked', 'awaiting_supplement'])
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const insertReviewInstance = (input: {
  tenantId: string
  entryId: string
  revisionId: string
  roundNo: number
  /**
   * Why this round exists: 'initial' is a submission, 'appeal' is its
   * participant contesting a conclusion, 'reopen' is staff contesting one on
   * the participant's behalf, 'reroute' a round moved onto a newer policy.
   */
  origin?: 'initial' | 'appeal' | 'reopen' | 'reroute'
  initiator?: 'participant' | 'staff'
  /** the round this one replaced, when a policy change opened it */
  supersedesInstanceId?: string | null
  /** the decision being contested, when this round is an appeal */
  appealedInstanceId?: string | null
  /** or the determination it contests, when no round produced that one */
  appealedRecognitionId?: string | null
  /** or the revocation it contests, which wrote no determination to name */
  appealedEventId?: string | null
  /** where this round may be ended; frozen when it opens (§32.63) */
  /** which version of the question's review policy this round walks */
  policyRevisionId: string
  /**
   * And which version of its recognition contract it determines under.
   *
   * The same revision as the policy today. It is its own column because the
   * two answer different questions - by what procedure, and against what
   * contract - and a round frozen against one must not silently start
   * determining against another.
   */
  recognitionRevisionId: string
  /** both routes, resolved and frozen for the whole round */
  effectivePolicy: unknown
  route: 'normal' | 'escalation'
  stageId: string
  roleIds: readonly string[]
  /** where the round stands, or nothing when its step resolved to no unit */
  nodeId: string | null
  nodePath: string | null
  state: 'active' | 'blocked'
  /** why nobody can act, when arriving blocked */
  blockedReason?: string | null
}) =>
  db
    .query((k) =>
      k
        .insertInto('ReviewInstance')
        .values({
          tenantId: input.tenantId,
          entryId: input.entryId,
          revisionId: input.revisionId,
          roundNo: input.roundNo,
          origin: input.origin ?? 'initial',
          initiator: input.initiator ?? 'participant',
          supersedesInstanceId: input.supersedesInstanceId ?? null,
          appealedInstanceId: input.appealedInstanceId ?? null,
          appealedRecognitionId: input.appealedRecognitionId ?? null,
          appealedEventId: input.appealedEventId ?? null,
          policyRevisionId: input.policyRevisionId,
          recognitionRevisionId: input.recognitionRevisionId,
          effectivePolicy: jsonb(input.effectivePolicy),
          currentRoute: input.route,
          currentStageId: input.stageId,
          state: input.state,
          blockedReason: input.state === 'blocked' ? (input.blockedReason ?? 'no-assignee') : null,
          currentRoleIds: uuids(input.roleIds),
          currentNodeId: input.nodeId,
          currentNodePath: ltree(input.nodePath),
        })
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String(row.id)))

/**
 * Moves an open round to the step it just entered, whether that came of an
 * approval carrying it onward or of an escalation handing it to the other route.
 * Conditional on the round still standing where the caller read it, so two
 * decisions on one round cannot both advance it.
 */
export const advanceReviewInstance = (input: {
  tenantId: string
  instanceId: string
  fromRoute: 'normal' | 'escalation'
  fromStageId: string
  toRoute: 'normal' | 'escalation'
  toStageId: string
  roleIds: readonly string[]
  /** where the round stands, or nothing when its step resolved to no unit */
  nodeId: string | null
  nodePath: string | null
  state: 'active' | 'blocked'
  /** why nobody can act at the step being entered, when arriving blocked */
  blockedReason?: string | null
}) =>
  db
    .query((k) =>
      k
        .updateTable('ReviewInstance')
        .set({
          currentRoute: input.toRoute,
          currentStageId: input.toStageId,
          currentRoleIds: uuids(input.roleIds),
          currentNodeId: input.nodeId,
          currentNodePath: ltree(input.nodePath),
          state: input.state,
          blockedReason: input.state === 'blocked' ? (input.blockedReason ?? 'no-assignee') : null,
        })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.instanceId)
        .where('state', 'in', ['active', 'blocked'])
        .where('currentRoute', '=', input.fromRoute)
        .where('currentStageId', '=', input.fromStageId)
        .returning('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length > 0))

/**
 * Ends the open round, if it is still open; the loser of a race writes
 * nothing.
 *
 * Open means `active`, `blocked` or `awaiting_supplement`. Blocked is a
 * round waiting for somebody to be appointed to the level it stands at,
 * awaiting_supplement one that paused itself to ask the person who filed for
 * more backing - running states, not conclusions - and the partial unique
 * index that admits one open round per entry counts all three. Ending only
 * `active` rounds left every blocked one unendable: the person who filed it
 * could not withdraw it, and nobody could be appointed to release it either,
 * so the claim was stuck for good. An open supplement request dies with
 * its round - answering already required the round to still be waiting -
 * but "dies" has to be WRITTEN: the row is history, and a row still
 * reading `open` shows a live ask on a round that no longer exists.
 * `superseded` on purpose, distinct from `cancelled`: the reviewer taking
 * their ask back and the round being ended over the asker's head are
 * different facts to an auditor.
 */
export const cancelReviewInstance = (input: {
  tenantId: string
  instanceId: string
  outcome: string
}) =>
  db
    .query((k) =>
      // one statement, two writes: the round closes, and whatever sitting it
      // still held dissolves with it - a panel left open on a closed round
      // would go on admitting voters to nothing
      sql<{ id: string }>`
        with closed as (
          update review_instances
          set state = 'completed', outcome = ${input.outcome}, completed_at = now(),
              blocked_reason = null
          where tenant_id = ${input.tenantId} and id = ${input.instanceId}
            and state in ('active', 'blocked', 'awaiting_supplement')
          returning id
        ), dissolved as (
          update review_panels p
          set state = 'superseded', closed_at = now()
          from closed
          where p.tenant_id = ${input.tenantId}
            and p.review_instance_id = closed.id
            and p.state = 'open'
        ), asked as (
          update review_supplement_requests r
          set status = 'superseded', cancelled_at = now()
          from closed
          where r.tenant_id = ${input.tenantId}
            and r.review_instance_id = closed.id
            and r.status = 'open'
        )
        select id from closed
      `.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows.length > 0))

export const insertReviewEvent = (input: {
  tenantId: string
  reviewInstanceId: string
  kind: string
  actorId: string | null
  /** where the round was standing; omitted for events that belong to the round */
  route?: 'normal' | 'escalation' | null
  stageId?: string | null
  /** the reason picked, or the system's own; written down with its words of today */
  reason?: PickedReason | null
  comment?: string | null
  suggestedPayload?: unknown
  /** what this word determined, when it determined anything */
  recognitionPayload?: unknown
  recognitionReason?: string | null
  recognitionHash?: string | null
}) =>
  db
    .query((k) =>
      k
        .insertInto('ReviewEvent')
        .values({
          tenantId: input.tenantId,
          reviewInstanceId: input.reviewInstanceId,
          kind: input.kind,
          actorId: input.actorId,
          route: input.route ?? null,
          stageId: input.stageId ?? null,
          reasonId: input.reason?.id ?? null,
          reason: input.reason?.label ?? null,
          comment: input.comment ?? null,
          ...(input.suggestedPayload !== undefined
            ? { suggestedPayload: jsonb(input.suggestedPayload) }
            : {}),
          ...(input.recognitionPayload !== undefined
            ? {
                recognitionPayload: jsonb(input.recognitionPayload),
                recognitionReason: input.recognitionReason ?? null,
                recognitionHash: input.recognitionHash ?? null,
              }
            : {}),
        } as never)
        // the id, because a determination cites the word that made it
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String(row.id)))

export interface EntryRoundRow {
  id: string
  roundNo: number
  state: string
  outcome: string | null
  revisionId: string
  /** how the round began: initial, appeal, reroute, reopen */
  origin: string
  supersedesInstanceId: string | null
  appealedInstanceId: string | null
  /** the determination contested, where the appeal named one instead of a round */
  appealedRecognitionId: string | null
  /** the revocation contested, where the conclusion was one */
  appealedEventId: string | null
  /** what it froze when it opened, and where it stands or stopped */
  policy: ResolvedPolicy
  route: ReviewRoute
  stageId: string
  createdAt: number
  completedAt: number | null
}

/** every review round this entry has been through, oldest first */
export const roundsOfEntry = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select([
          'id',
          'state',
          'outcome',
          'roundNo',
          'revisionId',
          'origin',
          'supersedesInstanceId',
          'appealedInstanceId',
          'appealedRecognitionId',
          'appealedEventId',
          'effectivePolicy',
          'currentRoute',
          'currentStageId',
        ])
        .select([epoch('created_at').as('createdMs'), epoch('completed_at').as('completedMs')])
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .orderBy('roundNo')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): EntryRoundRow => ({
          id: row.id,
          roundNo: row.roundNo,
          state: row.state,
          outcome: row.outcome,
          revisionId: row.revisionId,
          origin: row.origin,
          supersedesInstanceId: row.supersedesInstanceId,
          appealedInstanceId: row.appealedInstanceId,
          appealedRecognitionId: row.appealedRecognitionId,
          appealedEventId: row.appealedEventId,
          policy: row.effectivePolicy,
          route: row.currentRoute as ReviewRoute,
          stageId: row.currentStageId,
          createdAt: msOf(row.createdMs),
          completedAt: row.completedMs == null ? null : msOf(row.completedMs),
        })),
      ),
    )

/** one thing said or done in a round */
export interface RoundEvent {
  id: string
  kind: string
  /** where the round stood as it was said; null for what belongs to the round itself */
  route: ReviewRoute | null
  stageId: string | null
  actorId: string | null
  actorName: string | null
  reason: string | null
  comment: string | null
  suggestedPayload: unknown
  createdAt: number
}

/** the events of many rounds at once, grouped by round, oldest first */
export const eventsOfRounds = (tenantId: string, instanceIds: readonly string[]) =>
  instanceIds.length === 0
    ? Effect.succeed(new Map<string, RoundEvent[]>())
    : db
        .query((k) =>
          k
            .selectFrom('ReviewEvent as re')
            .leftJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 're.tenantId').onRef('u.id', '=', 're.actorId'),
            )
            .select([
              're.id',
              're.reviewInstanceId',
              're.kind',
              're.route',
              're.stageId',
              're.actorId',
              're.reason',
              're.comment',
              're.suggestedPayload',
              'u.displayName as actorName',
            ])
            .select([epoch('re.created_at').as('createdMs')])
            .where('re.tenantId', '=', tenantId)
            .where('re.reviewInstanceId', 'in', [...instanceIds])
            .orderBy('re.createdAt')
            .orderBy('re.id')
            .execute(),
        )
        .pipe(
          Effect.map((rows) => {
            const grouped = new Map<string, RoundEvent[]>()
            for (const row of rows) {
              const event: RoundEvent = {
                id: row.id,
                kind: row.kind,
                route: row.route as ReviewRoute | null,
                stageId: row.stageId,
                actorId: row.actorId,
                actorName: row.actorName,
                reason: row.reason,
                comment: row.comment,
                suggestedPayload: row.suggestedPayload ?? null,
                createdAt: msOf(row.createdMs),
              }
              const bucket = grouped.get(row.reviewInstanceId)
              if (bucket === undefined) grouped.set(row.reviewInstanceId, [event])
              else bucket.push(event)
            }
            return grouped
          }),
        )
