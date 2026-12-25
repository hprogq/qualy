import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch } from '../db/sql.ts'
import type { PickedReason } from './reasons.ts'

// Several people judging one stage: seats, votes, and what they came to.

export interface PanelRow {
  id: string
  reviewInstanceId: string
  route: 'normal' | 'escalation'
  stageId: string
  seatCount: number
  state: 'open' | 'resolved' | 'superseded'
  resolution: string | null
}

export const openPanelOf = (
  tenantId: string,
  instanceId: string,
  /** narrow to the sitting of one step, for a caller holding no lock */
  at?: { route: string; stageId: string },
) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewPanel')
        .select(['id', 'reviewInstanceId', 'route', 'stageId', 'seatCount', 'state', 'resolution'])
        .where('tenantId', '=', tenantId)
        .where('reviewInstanceId', '=', instanceId)
        .where('state', '=', 'open')
        .$if(at !== undefined, (query) =>
          query.where('route', '=', at!.route).where('stageId', '=', at!.stageId),
        )
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : ({
              id: row.id,
              reviewInstanceId: row.reviewInstanceId,
              route: row.route as PanelRow['route'],
              stageId: row.stageId,
              seatCount: row.seatCount,
              state: row.state as PanelRow['state'],
              resolution: row.resolution,
            } satisfies PanelRow),
      ),
    )

/**
 * Constitutes the sitting: one panel, one seat per member found eligible at
 * this moment. The seat count is frozen here and never changes; membership
 * afterwards is replacement, not growth (§32.66).
 */
export const createPanel = (input: {
  tenantId: string
  reviewInstanceId: string
  route: 'normal' | 'escalation'
  stageId: string
  members: readonly string[]
}) =>
  Effect.gen(function* () {
    const panel = yield* db.query((k) =>
      sql<{ id: string }>`
        insert into review_panels (tenant_id, review_instance_id, route, stage_id, seat_count)
        values (${input.tenantId}, ${input.reviewInstanceId}, ${input.route}, ${input.stageId},
                ${input.members.length})
        returning id
      `.execute(k),
    )
    const panelId = String(panel.rows[0]!.id)
    for (const [index, userId] of input.members.entries()) {
      yield* db.query((k) =>
        sql`
          insert into review_panel_assignments (tenant_id, panel_id, seat_no, user_id)
          values (${input.tenantId}, ${panelId}, ${index + 1}, ${userId})
        `.execute(k),
      )
    }
    return panelId
  })

export interface PanelSeatRow {
  assignmentId: string
  seatNo: number
  userId: string
  /** the vote this occupancy cast, if it has */
  voted: 'approve' | 'reject' | null
}

/** the live seats of one panel, with whether each has spoken */
export const livePanelSeats = (tenantId: string, panelId: string) =>
  db
    .query((k) =>
      sql<{ id: string; seat_no: number; user_id: string; decision: string | null }>`
        select pa.id, pa.seat_no, pa.user_id, v.decision
        from review_panel_assignments pa
        left join review_votes v on v.tenant_id = pa.tenant_id and v.assignment_id = pa.id
        where pa.tenant_id = ${tenantId} and pa.panel_id = ${panelId} and pa.ended_at is null
        order by pa.seat_no
      `.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): PanelSeatRow => ({
          assignmentId: String(row.id),
          seatNo: Number(row.seat_no),
          userId: String(row.user_id),
          voted: row.decision === null ? null : (String(row.decision) as 'approve' | 'reject'),
        })),
      ),
    )

/** ends an unvoted occupancy; a seat that has spoken is history and never ends */
export const endPanelAssignment = (input: {
  tenantId: string
  assignmentId: string
  reason: string
}) =>
  db
    .query((k) =>
      k
        // unaliased: the entity naming does not reach an aliased update target
        .updateTable('ReviewPanelAssignment')
        .set({ endedAt: sql<Date>`now()`, endedReason: input.reason })
        .where('ReviewPanelAssignment.tenantId', '=', input.tenantId)
        .where('ReviewPanelAssignment.id', '=', input.assignmentId)
        .where('ReviewPanelAssignment.endedAt', 'is', null)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('ReviewVote as v')
                .select('v.id')
                .whereRef('v.assignmentId', '=', 'ReviewPanelAssignment.id'),
            ),
          ),
        )
        .returning('ReviewPanelAssignment.id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length > 0))

/**
 * Takes an empty seat, atomically: the seat number is whichever of 1..count
 * has no live occupant, and the partial unique index turns the second of
 * two simultaneous claims away.
 */
export const claimPanelSeat = (input: { tenantId: string; panelId: string; userId: string }) =>
  db
    .query((k) =>
      sql<{ id: string; seat_no: number }>`
        insert into review_panel_assignments (tenant_id, panel_id, seat_no, user_id)
        select ${input.tenantId}, ${input.panelId}, free.seat_no, ${input.userId}
        from (
          select gs.seat_no
          from review_panels p
          cross join lateral generate_series(1, p.seat_count) as gs(seat_no)
          where p.tenant_id = ${input.tenantId} and p.id = ${input.panelId}
            and not exists (
              select 1 from review_panel_assignments pa
              where pa.panel_id = p.id and pa.seat_no = gs.seat_no and pa.ended_at is null
            )
          order by gs.seat_no
          limit 1
        ) as free
        returning id, seat_no
      `.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.length === 0 ? null : { assignmentId: String(rows[0]!.id), seatNo: rows[0]!.seat_no },
      ),
    )

export const insertVote = (input: {
  tenantId: string
  panelId: string
  assignmentId: string
  voterUserId: string
  decision: 'approve' | 'reject'
  reason: PickedReason | null
  comment: string | null
  /** which determination this ballot was cast on; the sitting's frozen one */
  recognitionHash?: string | null
}) =>
  db.query((k) =>
    sql`
      insert into review_votes
        (tenant_id, panel_id, assignment_id, voter_user_id, decision, reason_id, reason, comment, recognition_hash)
      values (${input.tenantId}, ${input.panelId}, ${input.assignmentId}, ${input.voterUserId},
              ${input.decision}, ${input.reason?.id ?? null}, ${input.reason?.label ?? null},
              ${input.comment}, ${input.recognitionHash ?? null})
    `.execute(k),
  )

export interface PanelVoteRow {
  voterUserId: string
  voterName: string | null
  decision: 'approve' | 'reject'
  reason: string | null
  comment: string | null
  createdAt: number
}

export const votesOfPanel = (tenantId: string, panelId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewVote as v')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'v.tenantId').onRef('u.id', '=', 'v.voterUserId'),
        )
        .select([
          'v.voterUserId',
          'u.displayName as voterName',
          'v.decision',
          'v.reason',
          'v.comment',
          epoch('v.created_at').as('createdMs'),
        ])
        .where('v.tenantId', '=', tenantId)
        .where('v.panelId', '=', panelId)
        .orderBy('v.createdAt')
        .orderBy('v.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): PanelVoteRow => ({
          voterUserId: String(row.voterUserId),
          voterName: row.voterName,
          decision: String(row.decision) as PanelVoteRow['decision'],
          reason: row.reason,
          comment: row.comment,
          createdAt: Number(row.createdMs),
        })),
      ),
    )

/** the sitting concludes, exactly once; the loser of a race writes nothing */
export const resolvePanel = (input: {
  tenantId: string
  panelId: string
  /**
   * 'rejected' is the sitting held at the ladder's end, where a split has
   * nowhere to be handed to and is therefore the refusal itself
   */
  resolution: 'approved' | 'escalated' | 'rejected'
}) =>
  db
    .query((k) =>
      k
        .updateTable('ReviewPanel')
        .set({ state: 'resolved', resolution: input.resolution, closedAt: sql`now()` })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.panelId)
        .where('state', '=', 'open')
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Dissolves whatever sitting the round still holds, without a resolution:
 * the round left (withdrawn, rerouted, returned) or its evidence changed
 * under the sitting (a supplement was answered). Votes stay readable; they
 * count for nothing.
 */
export const supersedeOpenPanels = (tenantId: string, instanceId: string) =>
  db.query((k) =>
    k
      .updateTable('ReviewPanel')
      .set({ state: 'superseded', closedAt: sql`now()` })
      .where('tenantId', '=', tenantId)
      .where('reviewInstanceId', '=', instanceId)
      .where('state', '=', 'open')
      .execute(),
  )

export interface StageOpinionRow {
  stageId: string
  votes: readonly PanelVoteRow[]
}

/**
 * What the concluded sittings of this round said, per stage, for the next
 * judge: a split panel's whole value is that the辅导员 reads both sides.
 * Resolved panels only - an open sitting's votes are sealed from everybody,
 * its own members first (§32.66), and a superseded sitting judged evidence
 * that has since changed.
 */
export const resolvedPanelOpinions = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewPanel as p')
        .innerJoin('ReviewVote as v', (join) =>
          join.onRef('v.tenantId', '=', 'p.tenantId').onRef('v.panelId', '=', 'p.id'),
        )
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'v.tenantId').onRef('u.id', '=', 'v.voterUserId'),
        )
        .select([
          'p.stageId',
          'v.voterUserId',
          'u.displayName as voterName',
          'v.decision',
          'v.reason',
          'v.comment',
          epoch('v.created_at').as('createdMs'),
        ])
        .where('p.tenantId', '=', tenantId)
        .where('p.reviewInstanceId', '=', instanceId)
        .where('p.state', '=', 'resolved')
        .orderBy('p.createdAt')
        .orderBy('v.createdAt')
        .orderBy('v.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const byStage = new Map<string, PanelVoteRow[]>()
        for (const row of rows) {
          const bucket = byStage.get(String(row.stageId)) ?? []
          bucket.push({
            voterUserId: String(row.voterUserId),
            voterName: row.voterName,
            decision: String(row.decision) as PanelVoteRow['decision'],
            reason: row.reason,
            comment: row.comment,
            createdAt: Number(row.createdMs),
          })
          byStage.set(String(row.stageId), bucket)
        }
        return byStage
      }),
    )

/**
 * Freeze what a sitting is voting on, if nobody has yet.
 *
 * The first ballot decides the text: three reviewers approving three
 * different determinations is not a decision anybody could act on. Written
 * with the lock condition in the statement, so two ballots racing produce
 * one frozen proposal rather than two.
 */
export const lockPanelRecognition = (input: {
  tenantId: string
  panelId: string
  values: Record<string, unknown>
  hash: string
  /** why it differs from what the sitting inherited, when it does */
  reason: string | null
}) =>
  db.query((k) =>
    k
      .updateTable('ReviewPanel')
      .set({
        recognitionPayload: sql`${JSON.stringify(input.values)}::jsonb`,
        recognitionHash: input.hash,
        recognitionReason: input.reason,
        recognitionLockedAt: sql`now()`,
      })
      .where('tenantId', '=', input.tenantId)
      .where('id', '=', input.panelId)
      .where('recognitionLockedAt', 'is', null)
      .execute(),
  )

/** what an open sitting has frozen, read inside the transaction that votes */
export const panelRecognitionOf = (tenantId: string, panelId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewPanel')
        .select(['recognitionPayload', 'recognitionHash', 'recognitionReason'])
        .where('tenantId', '=', tenantId)
        .where('id', '=', panelId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined || (row as { recognitionHash: string | null }).recognitionHash === null
          ? null
          : {
              values:
                (row as { recognitionPayload: Record<string, unknown> }).recognitionPayload ?? {},
              hash: String((row as { recognitionHash: string }).recognitionHash),
              // the sitting's own explanation, carried to the word that ends
              // the round: "why provincial rather than national" is the part
              // of a determination a later reader actually needs
              reason: (row as { recognitionReason: string | null }).recognitionReason,
            },
      ),
    )
