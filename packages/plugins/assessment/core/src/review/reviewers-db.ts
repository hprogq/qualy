import { Effect } from 'effect'
import { type Expression, expressionBuilder, type ExpressionBuilder, sql } from 'kysely'
import { stillAsAccepted } from '../access/db.ts'
import { db, type Schema, uuids } from '../db/sql.ts'

// The one definition of who may judge a round, and of who may read it.

/** what the predicate is asked about; values or column references alike */
export interface ReviewerRefs {
  readonly tenantId: Expression<string>
  readonly batchId: Expression<string>
  readonly nodeId: Expression<string | null>
  /** a uuid[] expression: the stage's roles */
  readonly roleIds: Expression<readonly string[]>
  readonly userId: Expression<string>
  readonly subjectUserId: Expression<string>
  readonly actorId: Expression<string | null>
}

/**
 * The one definition of "may review this stage" (§11.3). Submit's arrival
 * check, the inbox and the decision endpoints all ask this same fragment,
 * so "the submit found a reviewer the inbox never shows" cannot be written.
 *
 * One assignment carries the whole answer. Standing: one of the stage's
 * roles anchored at exactly the stage's node - exact on purpose (§14,
 * §32.23): a grant anchored higher up does not reach down into the stage,
 * however wide its coverage, or a role mis-granted at the college would
 * quietly review every class below it. Coverage itself says nothing about
 * membership either way, so the ordinary subtree grant an administrator
 * writes at that unit is a member like any other - live, role active,
 * holder enabled, resource general or this batch. And
 * the batch accepted assessment.review.process from THAT assignment, not
 * merely from some assignment of theirs: acceptance names sources one by
 * one, so a new stage grant may not walk in on an older assignment's
 * acceptance - it becomes reviewable when it is itself accepted. Minus what
 * the batch took back, minus distance: neither the subject nor whoever
 * authored the revision under judgment.
 *
 * The phase gate is deliberately not in here: it answers "is this act open
 * this minute" and binds the acts (inbox, decisions), while this fragment
 * also answers submit's "does anyone exist to receive this" - asked during
 * an entry phase, when the review phase has usually not begun.
 */
const mayReview = (r: ReviewerRefs) => {
  const eb = expressionBuilder<Schema>()
  return eb.and([
    eb.exists(
      eb
        .selectFrom('RoleGrant as rg')
        .innerJoin('Role as ro', (join) =>
          join.onRef('ro.tenantId', '=', 'rg.tenantId').onRef('ro.id', '=', 'rg.roleId'),
        )
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'rg.tenantId').onRef('u.id', '=', 'rg.userId'),
        )
        .innerJoin('BatchAccessSource as bas', (join) =>
          join
            .onRef('bas.tenantId', '=', 'rg.tenantId')
            .onRef('bas.roleAssignmentId', '=', 'rg.id')
            .on('bas.batchId', '=', r.batchId)
            .onRef('bas.subjectId', '=', 'rg.userId'),
        )
        .innerJoin('BatchAccessSourcePermission as sp', (join) =>
          join
            .onRef('sp.tenantId', '=', 'bas.tenantId')
            .onRef('sp.sourceId', '=', 'bas.id')
            .on('sp.permissionCode', '=', 'assessment.review.process'),
        )
        .select('rg.id')
        .where('rg.tenantId', '=', r.tenantId)
        .where('rg.userId', '=', r.userId)
        .where('rg.orgNodeId', '=', r.nodeId)
        .where((q) => q('rg.roleId', '=', q.fn.any(r.roleIds)))
        .where('rg.revokedAt', 'is', null)
        .where((q) =>
          q.or([q('rg.validFrom', 'is', null), q('rg.validFrom', '<=', sql<Date>`now()`)]),
        )
        .where((q) =>
          q.or([q('rg.validUntil', 'is', null), q('rg.validUntil', '>', sql<Date>`now()`)]),
        )
        .where('ro.status', '=', 'active')
        .where(stillAsAccepted())
        .where('u.enabled', '=', true)
        .where((q) =>
          q.or([
            q('ro.permissionMode', '=', 'all-active'),
            q.exists(
              q
                .selectFrom('RolePermission as rp')
                .innerJoin('Permission as pe', 'pe.id', 'rp.permissionId')
                .select('rp.roleId')
                .whereRef('rp.tenantId', '=', 'ro.tenantId')
                .whereRef('rp.roleId', '=', 'ro.id')
                .whereRef('pe.code', '=', 'sp.permissionCode'),
            ),
          ]),
        )
        .where((q) =>
          q.not(
            q.exists(
              q
                .selectFrom('BatchAccessDeny as dn')
                .select('dn.id')
                .whereRef('dn.tenantId', '=', 'bas.tenantId')
                .whereRef('dn.batchId', '=', 'bas.batchId')
                .whereRef('dn.subjectId', '=', 'bas.subjectId')
                .whereRef('dn.permissionCode', '=', 'sp.permissionCode'),
            ),
          ),
        )
        .where((q) =>
          q.or([
            q('rg.resourceNamespace', 'is', null),
            q.and([
              q('rg.resourceNamespace', '=', 'assessment'),
              q('rg.resourceType', '=', 'batch'),
              q('rg.resourceId', '=', r.batchId),
            ]),
          ]),
        ),
    ),
    eb(r.userId, '<>', r.subjectUserId),
    eb(r.actorId, 'is distinct from', r.userId),
  ])
}

/** what acting on one specific round adds to stage membership */
export interface RoundActorRefs extends ReviewerRefs {
  /** the instance's id, as a value or column reference */
  readonly instanceId: Expression<string>
  /** the route the round currently walks */
  readonly route: Expression<string>
}

/** the event kinds that count as a formal judgment by their actor */
const JUDGED_KINDS = ['approved', 'rejected', 'escalated', 'opinion-approved', 'opinion-rejected']

/**
 * Same-round independence (§32.66): once a round is in the escalation
 * process, no later step of it may be worked by somebody who already made
 * a formal judgment at an earlier step of THIS round - the班委 who
 * approved, the reviewer who escalated, the panel member who voted. The
 * ordinary route resolves people live and keeps no such memory, and an
 * appeal is a new round that starts clean: the prior round's deciders are
 * eligible again, on purpose.
 *
 * Two sources of "already judged", because panels record votes rather
 * than events: the round's formal events, and votes in any of its panels
 * that still count (a superseded panel's votes were about evidence that
 * has since changed, and voting again after a supplement is the point).
 */
const independentAt = (r: RoundActorRefs) => {
  const eb = expressionBuilder<Schema>()
  return eb.or([
    eb(r.route, '<>', 'escalation'),
    eb.not(
      eb.or([
        eb.exists(
          eb
            .selectFrom('ReviewEvent as xe')
            .select('xe.id')
            .where('xe.tenantId', '=', r.tenantId)
            .where('xe.reviewInstanceId', '=', r.instanceId)
            .where('xe.actorId', '=', r.userId)
            .where('xe.kind', 'in', JUDGED_KINDS),
        ),
        eb.exists(
          eb
            .selectFrom('ReviewVote as xv')
            .innerJoin('ReviewPanel as xp', (join) =>
              join.onRef('xp.tenantId', '=', 'xv.tenantId').onRef('xp.id', '=', 'xv.panelId'),
            )
            .select('xv.id')
            .where('xv.tenantId', '=', r.tenantId)
            .where('xp.reviewInstanceId', '=', r.instanceId)
            .where('xv.voterUserId', '=', r.userId)
            .where('xp.state', '<>', 'superseded'),
        ),
      ]),
    ),
  ])
}

/**
 * A sitting panel admits its own UNVOTED members and lets a newcomer fill
 * an empty seat; it never widens. The unvoted check lives here and cannot
 * be delegated: `independentAt` only turns voters away on the escalation
 * route (a normal route deliberately lets the same people sit again in a
 * later round), and a voted seat never ends - so without it a member who
 * had already cast their ballot kept mayActOn, kept the round in their
 * queue, and could still escalate the whole sitting away. A ballot spends
 * the seat: every further act belongs to the members still to vote, or to
 * whoever legitimately fills an empty chair. No open panel means the stage
 * is not a sitting at all (or the sitting has not been constituted yet),
 * and membership alone decides.
 */
const seatedOrSeatable = (r: {
  readonly tenantId: Expression<string>
  readonly instanceId: Expression<string>
  readonly userId: Expression<string>
}) => {
  const eb = expressionBuilder<Schema>()
  const openPanels = () =>
    eb
      .selectFrom('ReviewPanel as op')
      .where('op.tenantId', '=', r.tenantId)
      .where('op.reviewInstanceId', '=', r.instanceId)
      .where('op.state', '=', 'open')
  return eb.or([
    eb.not(eb.exists(openPanels().select('op.id'))),
    // an unvoted seat of one's own
    eb.exists(
      openPanels()
        .innerJoin('ReviewPanelAssignment as pa', (join) =>
          join.onRef('pa.tenantId', '=', 'op.tenantId').onRef('pa.panelId', '=', 'op.id'),
        )
        .select('pa.id')
        .where('pa.userId', '=', r.userId)
        .where('pa.endedAt', 'is', null)
        .where((q) =>
          q.not(
            q.exists(
              q
                .selectFrom('ReviewVote as sv')
                .select('sv.id')
                .whereRef('sv.tenantId', '=', 'pa.tenantId')
                .whereRef('sv.assignmentId', '=', 'pa.id'),
            ),
          ),
        ),
    ),
    // an empty chair, for somebody not already seated
    eb.exists(
      openPanels()
        .select('op.id')
        .where((q) =>
          q(
            q
              .selectFrom('ReviewPanelAssignment as pa2')
              .select((count) => count.fn.countAll<number>().as('n'))
              .whereRef('pa2.tenantId', '=', 'op.tenantId')
              .whereRef('pa2.panelId', '=', 'op.id')
              .where('pa2.endedAt', 'is', null),
            '<',
            q.ref('op.seatCount'),
          ),
        )
        .where((q) =>
          q.not(
            q.exists(
              q
                .selectFrom('ReviewPanelAssignment as pa3')
                .select('pa3.id')
                .whereRef('pa3.tenantId', '=', 'op.tenantId')
                .whereRef('pa3.panelId', '=', 'op.id')
                .where('pa3.userId', '=', r.userId)
                .where('pa3.endedAt', 'is', null),
            ),
          ),
        ),
    ),
  ])
}

/**
 * The rounds standing at a node the reader holds any live grant at.
 *
 * Implied by `mayReview` - a judge's grant sits at the round's own node, for
 * the same person, unrevoked - so adding it to a list changes no answer. What
 * it changes is where the list starts: from the reader's own nodes, through
 * the review index on (tenant, state, current node), instead of evaluating
 * the whole predicate over every open round of the batch before sorting and
 * paging. A reader with no grants anywhere reads nothing at all.
 */
export const atHeldNode = (
  tenantId: string,
  userId: string,
  /** the round's current node, wherever the query aliased it */
  currentNodeId: Expression<string | null>,
) => {
  const eb = expressionBuilder<Schema>()
  return eb(
    currentNodeId,
    '=',
    eb.fn.any(
      eb.fn<string[]>('array', [
        eb
          .selectFrom('RoleGrant as rg')
          .select('rg.orgNodeId')
          .where('rg.tenantId', '=', tenantId)
          .where('rg.userId', '=', userId)
          .where('rg.revokedAt', 'is', null)
          .where('rg.orgNodeId', 'is not', null),
      ]),
    ),
  )
}

/**
 * The whole of "may act on this round now": stage membership, same-round
 * independence, and a seat where the stage is a sitting. Every reader and
 * writer of a round's queue asks this one composition, so "the queue
 * shows what the decision refuses" cannot be written.
 */
export const mayActOn = (r: RoundActorRefs) =>
  expressionBuilder<Schema>().and([mayReview(r), independentAt(r), seatedOrSeatable(r)])

/** the stage's judges as submit must find them: enumerate, then hold each to the definition */
export const reviewersAt = (input: {
  tenantId: string
  batchId: string
  nodeId: string
  roleIds: readonly string[]
  subjectUserId: string
  actorId: string
  /**
   * Apply same-round independence against this round: whoever already made
   * a formal judgment at an earlier step of it is not counted. Passed only
   * when the stage being asked about is an escalation step of that round.
   */
  excludeJudgedOfInstanceId?: string
}) =>
  input.roleIds.length === 0
    ? Effect.succeed([] as readonly string[])
    : db
        .query((k) =>
          k
            .selectFrom('RoleGrant as rg0')
            .select('rg0.userId')
            .distinct()
            .where('rg0.tenantId', '=', input.tenantId)
            .where('rg0.orgNodeId', '=', input.nodeId)
            .where((eb) => eb('rg0.roleId', '=', eb.fn.any(uuids(input.roleIds))))
            .where('rg0.revokedAt', 'is', null)
            .where((eb) => {
              const refs = {
                tenantId: eb.val(input.tenantId),
                batchId: eb.val(input.batchId),
                nodeId: eb.val(input.nodeId),
                roleIds: uuids(input.roleIds),
                userId: eb.ref('rg0.userId'),
                subjectUserId: eb.val(input.subjectUserId),
                actorId: eb.val(input.actorId),
              }
              return input.excludeJudgedOfInstanceId === undefined
                ? mayReview(refs)
                : eb.and([
                    mayReview(refs),
                    independentAt({
                      ...refs,
                      instanceId: eb.val(input.excludeJudgedOfInstanceId),
                      route: eb.val('escalation'),
                    }),
                  ])
            })
            .execute(),
        )
        .pipe(Effect.map((rows) => rows.map((row) => String(row.userId))))

/**
 * The states in which a round still belongs to its stage's reviewers.
 *
 * This list is the reviewer's read-and-act boundary in one place: a
 * reviewer's reach is their unfinished duty, not their history, so the
 * moment a decision hands the round on or ends it, the stage they matched
 * stops answering for them. An open ask (`awaiting_supplement`) keeps the
 * round theirs, because their task has not ended; a stalled stage
 * (`blocked`) likewise still awaits somebody at it.
 */
export const OPEN_REVIEW_STATES = ['active', 'blocked', 'awaiting_supplement'] as const

/** how many rounds of a batch are not over yet */
const openRoundCountOfBatch = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as ri')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .select((eb) => eb.fn.countAll<string>().as('open'))
        .where('ri.tenantId', '=', tenantId)
        .where('e.batchId', '=', batchId)
        .where('ri.state', 'in', OPEN_REVIEW_STATES)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.open)))

/**
 * How many claims of a batch are not settled yet. Ending it asks this: once a
 * batch is read-only nobody can decide, answer or unblock a round, and nobody
 * can put right what they were given time to, so either one left open would
 * stay as it is for good.
 */
export const unsettledCountOfBatch = (tenantId: string, batchId: string) =>
  Effect.zipWith(
    openRoundCountOfBatch(tenantId, batchId),
    db.query((k) =>
      k
        .selectFrom('Entry')
        .select((eb) => eb.fn.countAll<string>().as('given'))
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('reviseBy', 'is not', null)
        .executeTakeFirstOrThrow(),
    ),
    (rounds, returned) => rounds + Number(returned.given),
  )

/** whether the state still has reviewers at all, for the read predicates */
export const isOpenReviewState = (state: string): boolean =>
  (OPEN_REVIEW_STATES as readonly string[]).includes(state)

/** what the open-ask rule is asked about; values or column references alike */
export interface OpenAskRefs {
  readonly tenantId: Expression<string>
  readonly instanceId: Expression<string>
  /** the round's state, so the fragment can stay out of the way when no ask is out */
  readonly state: Expression<string>
  readonly userId: Expression<string>
}

/**
 * The one definition of the open-ask narrowing (§32.70). A stage is a
 * shared pool, but the ask one reviewer sent is their own unfinished
 * business: while the round waits for material only the asker still holds
 * it, and every eligible reviewer gets it back the moment the answer
 * returns the round to the pool.
 *
 * It sits beside mayActOn rather than inside it because acting and reading
 * part company here, and because the acts already answer for themselves
 * (decideReview refuses while an ask is open, cancelSupplement checks the
 * requester first). Every door that reads a round AS ITS REVIEWER asks this
 * fragment: the narrowing first landed on the round's own reader alone, and
 * the file and history doors went on serving the colleague it had refused.
 */
export const heldThroughOpenAsk = (r: OpenAskRefs) => {
  const eb = expressionBuilder<Schema>()
  return eb.or([
    eb(r.state, '<>', 'awaiting_supplement'),
    eb.exists(
      eb
        .selectFrom('ReviewSupplementRequest as ask')
        .select('ask.id')
        .where('ask.tenantId', '=', r.tenantId)
        .where('ask.reviewInstanceId', '=', r.instanceId)
        .where('ask.status', '=', 'open')
        .where('ask.requestedBy', '=', r.userId),
    ),
  ])
}

/** one round as the callers hold it in memory, for the per-row predicates */
export interface RoundRef {
  id: string
  batchId: string
  currentRoute: 'normal' | 'escalation'
  currentNodeId: string | null
  currentRoleIds: readonly string[]
  subjectUserId: string
  actorId: string
}

const refsOf = (tenantId: string, userId: string, instance: RoundRef): RoundActorRefs => {
  const eb = expressionBuilder<Schema>()
  return {
    tenantId: eb.val(tenantId),
    batchId: eb.val(instance.batchId),
    nodeId: eb.val(instance.currentNodeId),
    roleIds: uuids(instance.currentRoleIds),
    userId: eb.val(userId),
    subjectUserId: eb.val(instance.subjectUserId),
    actorId: eb.val(instance.actorId),
    instanceId: eb.val(instance.id),
    route: eb.val<string>(instance.currentRoute),
  }
}

/** the tables a queue row joins under the aliases every queue uses */
type QueueRow = ExpressionBuilder<
  Schema & {
    ri: Schema['ReviewInstance']
    e: Schema['Entry']
    bp: Schema['BatchParticipant']
    er: Schema['EntryRevision']
  },
  'ri' | 'e' | 'bp' | 'er'
>

/** the round a queue row names, as mayActOn asks about it */
export const roundActor = (eb: QueueRow, tenantId: string, userId: string): RoundActorRefs => ({
  tenantId: eb.val(tenantId),
  batchId: eb.ref('e.batchId'),
  nodeId: eb.ref('ri.currentNodeId'),
  roleIds: eb.ref('ri.currentRoleIds'),
  userId: eb.val(userId),
  subjectUserId: eb.ref('bp.userId'),
  actorId: eb.ref('er.actorId'),
  instanceId: eb.ref('ri.id'),
  route: eb.ref('ri.currentRoute'),
})

/** one person against one instance's stage, for the decision endpoints */
export const userMayReview = (input: { tenantId: string; userId: string; instance: RoundRef }) =>
  input.instance.currentRoleIds.length === 0
    ? Effect.succeed(false)
    : db
        .query((k) =>
          k
            .selectNoFrom(mayActOn(refsOf(input.tenantId, input.userId, input.instance)).as('ok'))
            .executeTakeFirstOrThrow(),
        )
        .pipe(Effect.map((row) => Boolean(row.ok)))

/**
 * The same person against a round they mean only to READ. Matching the
 * stage is not enough while an ask is out (§32.70): the colleague still
 * belongs to the pool, but the round is not theirs to read until the
 * answer brings it back.
 */
export const userMayReadReview = (input: {
  tenantId: string
  userId: string
  instance: RoundRef & { state: string }
}) =>
  input.instance.currentRoleIds.length === 0
    ? Effect.succeed(false)
    : db
        .query((k) =>
          k
            .selectNoFrom((eb) =>
              eb
                .and([
                  mayActOn(refsOf(input.tenantId, input.userId, input.instance)),
                  heldThroughOpenAsk({
                    tenantId: eb.val(input.tenantId),
                    instanceId: eb.val(input.instance.id),
                    state: eb.val(input.instance.state),
                    userId: eb.val(input.userId),
                  }),
                ])
                .as('ok'),
            )
            .executeTakeFirstOrThrow(),
        )
        .pipe(Effect.map((row) => Boolean(row.ok)))

/**
 * Whether any open round of this claim is this person's to READ, for the
 * entry-side doors. Same boundary as the round's own reader, open ask and
 * all: reading the claim's history is reading the round by another name.
 */
export const mayReviewEntry = (input: { tenantId: string; userId: string; entryId: string }) =>
  db
    .query((k) =>
      k
        .selectNoFrom((eb) =>
          eb
            .exists(
              eb
                .selectFrom('ReviewInstance as ri')
                .innerJoin('Entry as e', (join) =>
                  join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
                )
                .innerJoin('BatchParticipant as bp', (join) =>
                  join
                    .onRef('bp.tenantId', '=', 'e.tenantId')
                    .onRef('bp.id', '=', 'e.participantId'),
                )
                .innerJoin('EntryRevision as er', (join) =>
                  join
                    .onRef('er.tenantId', '=', 'ri.tenantId')
                    .onRef('er.id', '=', 'ri.revisionId'),
                )
                .select('ri.id')
                .where('ri.tenantId', '=', input.tenantId)
                .where('ri.entryId', '=', input.entryId)
                .where('ri.state', 'in', [...OPEN_REVIEW_STATES])
                .where((row) =>
                  heldThroughOpenAsk({
                    tenantId: row.ref('ri.tenantId'),
                    instanceId: row.ref('ri.id'),
                    state: row.ref('ri.state'),
                    userId: row.val(input.userId),
                  }),
                )
                .where((row) => mayActOn(roundActor(row, input.tenantId, input.userId))),
            )
            .as('ok'),
        )
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Boolean(row.ok)))

/** a user id nobody has, so a per-person exclusion excludes nobody */
export const NOBODY = '00000000-0000-0000-0000-000000000000'
