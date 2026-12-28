import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, msOf, uuids } from '../db/sql.ts'
import type { ResolvedPolicy } from './chain.ts'
import { OPEN_REVIEW_STATES } from './reviewers-db.ts'

// A review round: its row, what it is about, and how it moves and ends.
//
// Same conventions as the neighbouring modules: epoch milliseconds out,
// jsonb parsed, no floats.

export interface ReviewInstanceDetailRow {
  id: string
  state: 'active' | 'blocked' | 'awaiting_supplement' | 'completed'
  outcome: string | null
  currentRoute: 'normal' | 'escalation'
  currentStageId: string
  effectivePolicy: ResolvedPolicy
  roundNo: number
  entryId: string
  revisionId: string
  /** the recognition contract this round determines under, frozen when it opened */
  recognitionRevisionId: string
  /** why this round exists, which decides what it inherits */
  origin: 'initial' | 'appeal' | 'reopen' | 'reroute'
  /** the decision being contested, when this round is an appeal */
  appealedInstanceId: string | null
  /** or the determination it contests, when no round produced that one */
  appealedRecognitionId: string | null
  /** or the revocation it contests, which wrote no determination */
  appealedEventId: string | null
  /** the round this one replaced, when a policy change opened it */
  supersedesInstanceId: string | null
  currentNodeId: string | null
  currentRoleIds: readonly string[]
  createdAt: number
  completedAt: number | null
  batchId: string
  batchName: string
  batchStatus: string
  itemId: string
  itemTitle: string
  itemType: string
  participantId: string
  subjectUserId: string
  subjectName: string
  subjectBusinessNo: string | null
  /** the unit the participant stands in, by the live tree; null if it went */
  unitName: string | null
  /** their frozen lineage from the root down, named by the live tree; null where a unit went */
  unitPath: readonly (string | null)[]
  actorId: string
  itemRevisionId: string
  maxEntries: number | null
  scoreGroupId: string
  batchMaterialRange: string
  /** the reasons as configured on the batch, read through ./reasons.ts */
  batchReviewReasons: unknown
}

/**
 * Whether real review work has begun on these rounds, and where each came
 * from.
 *
 * "Begun" is a formal act by a reviewer - a decision, an escalation, an
 * opinion climbing a ladder, an ask for more material, or any ballot cast
 * in a sitting - and it survives re-routing: a continuation round carries
 * its predecessors' work along the `supersedes_instance_id` lineage, or a
 * policy edit would quietly re-open a door the work had closed. Arrival
 * noise (submitted, assignee-not-found, stage-skipped) is not work.
 */
const WORK_KINDS = [
  'approved',
  'rejected',
  'escalated',
  'opinion-approved',
  'opinion-rejected',
  'supplement-requested',
]

export const withdrawStandingsOf = (tenantId: string, instanceIds: readonly string[]) =>
  instanceIds.length === 0
    ? Effect.succeed(new Map<string, { origin: string; begun: boolean; open: boolean }>())
    : db
        .query((k) =>
          k
            // each round with every round it continues, back along supersedes
            .withRecursive('lineage(rootId, id)', (q) =>
              q
                .selectFrom('ReviewInstance as ri')
                .select(['ri.id as rootId', 'ri.id as id'])
                .where('ri.tenantId', '=', tenantId)
                .where((eb) => eb('ri.id', '=', eb.fn.any(uuids(instanceIds))))
                .unionAll(
                  q
                    .selectFrom('lineage as l')
                    .innerJoin('ReviewInstance as cur', (join) =>
                      join.on('cur.tenantId', '=', tenantId).onRef('cur.id', '=', 'l.id'),
                    )
                    .innerJoin('ReviewInstance as prior', (join) =>
                      join
                        .on('prior.tenantId', '=', tenantId)
                        .onRef('prior.id', '=', 'cur.supersedesInstanceId'),
                    )
                    .select(['l.rootId', 'prior.id as id']),
                ),
            )
            .selectFrom('ReviewInstance as ri')
            .select((eb) => [
              'ri.id as id',
              'ri.origin as origin',
              eb
                .or([
                  eb.exists(
                    eb
                      .selectFrom('ReviewEvent as ev')
                      .innerJoin('lineage as l', (join) =>
                        join
                          .onRef('l.rootId', '=', 'ri.id')
                          .onRef('l.id', '=', 'ev.reviewInstanceId'),
                      )
                      .select('ev.id')
                      .where('ev.tenantId', '=', tenantId)
                      .where('ev.kind', 'in', WORK_KINDS),
                  ),
                  eb.exists(
                    eb
                      .selectFrom('ReviewVote as v')
                      .innerJoin('ReviewPanel as pn', (join) =>
                        join
                          .onRef('pn.tenantId', '=', 'v.tenantId')
                          .onRef('pn.id', '=', 'v.panelId'),
                      )
                      .innerJoin('lineage as l2', (join) =>
                        join
                          .onRef('l2.rootId', '=', 'ri.id')
                          .onRef('l2.id', '=', 'pn.reviewInstanceId'),
                      )
                      .select('v.id')
                      .where('v.tenantId', '=', tenantId),
                  ),
                ])
                .$castTo<boolean>()
                .as('begun'),
              eb('ri.state', '<>', 'completed').$castTo<boolean>().as('open'),
            ])
            .where('ri.tenantId', '=', tenantId)
            .where((eb) => eb('ri.id', '=', eb.fn.any(uuids(instanceIds))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row) => [
                  row.id,
                  { origin: row.origin, begun: row.begun, open: row.open },
                ]),
              ),
          ),
        )

/** an instance with everything around it that reading or judging it needs */
export const instanceOf = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as ri')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .innerJoin('AssessmentBatch as b', (join) =>
          join.onRef('b.tenantId', '=', 'e.tenantId').onRef('b.id', '=', 'e.batchId'),
        )
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .innerJoin('BatchParticipant as bp', (join) =>
          join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
        )
        .innerJoin('User as su', (join) =>
          join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
        )
        .innerJoin('EntryRevision as er', (join) =>
          join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
        )
        .leftJoin('OrgNode as un', (join) =>
          join
            .onRef('un.tenantId', '=', 'bp.tenantId')
            .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
        )
        .select([
          'ri.id',
          'ri.state',
          'ri.outcome',
          'ri.currentRoute',
          'ri.currentStageId',
          'ri.effectivePolicy',
          'ri.roundNo',
          'ri.entryId',
          'ri.revisionId',
          'ri.recognitionRevisionId',
          // why this round exists, and what it stands on: a determination is
          // inherited from the round being revisited, never from whatever
          // the claim last happened to be recognised as
          'ri.origin',
          'ri.appealedInstanceId',
          'ri.appealedRecognitionId',
          'ri.appealedEventId',
          'ri.supersedesInstanceId',
          'ri.currentNodeId',
          'ri.currentRoleIds',
          'e.batchId',
          'b.name as batchName',
          'b.status as batchStatus',
          'b.reviewReasons as batchReviewReasons',
          'e.itemId',
          'i.title as itemTitle',
          'i.itemType',
          'i.maxEntries',
          'i.scoreGroupId',
          'e.participantId',
          'bp.userId as subjectUserId',
          'su.displayName as subjectName',
          'su.businessNo as subjectBusinessNo',
          'un.name as unitName',
          'er.actorId',
          'er.itemRevisionId',
        ])
        .select((eb) => [
          eb.cast<string>('b.materialRange', 'text').as('batchMaterialRange'),
          // the lineage is stored from the unit up, so it is read backwards;
          // walking jsonb with its ordinality is PostgreSQL's own
          sql<(string | null)[]>`coalesce((
            select array_agg(n.name order by step.at desc)
            from jsonb_array_elements(${eb.ref('bp.anchorLineage')})
              with ordinality as step(element, at)
            left join org_nodes n
              on n.tenant_id = ${eb.ref('bp.tenantId')}
              and n.id = (step.element->>'nodeId')::uuid
          ), '{}')`.as('unitPath'),
          epoch('ri.created_at').as('createdMs'),
          epoch('ri.completed_at').as('completedMs'),
        ])
        .where('ri.tenantId', '=', tenantId)
        .where('ri.id', '=', instanceId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : ({
              id: row.id,
              state: row.state as ReviewInstanceDetailRow['state'],
              outcome: row.outcome,
              currentRoute: row.currentRoute as ReviewInstanceDetailRow['currentRoute'],
              currentStageId: row.currentStageId,
              // rounds opened before the split stored one list with a marker
              effectivePolicy: row.effectivePolicy,
              roundNo: row.roundNo,
              entryId: row.entryId,
              revisionId: row.revisionId,
              recognitionRevisionId: row.recognitionRevisionId,
              origin: row.origin as ReviewInstanceDetailRow['origin'],
              appealedInstanceId: row.appealedInstanceId,
              appealedRecognitionId: row.appealedRecognitionId,
              appealedEventId: row.appealedEventId,
              supersedesInstanceId: row.supersedesInstanceId,
              currentNodeId: row.currentNodeId,
              currentRoleIds: row.currentRoleIds,
              createdAt: msOf(row.createdMs),
              completedAt: row.completedMs == null ? null : msOf(row.completedMs),
              batchId: row.batchId,
              batchName: row.batchName,
              batchStatus: row.batchStatus,
              itemId: row.itemId,
              itemTitle: row.itemTitle,
              itemType: row.itemType,
              participantId: row.participantId,
              subjectUserId: row.subjectUserId,
              subjectName: row.subjectName,
              subjectBusinessNo: row.subjectBusinessNo,
              unitName: row.unitName,
              unitPath: row.unitPath,
              actorId: row.actorId,
              itemRevisionId: row.itemRevisionId,
              maxEntries: row.maxEntries,
              scoreGroupId: row.scoreGroupId,
              batchMaterialRange: String(row.batchMaterialRange),
              batchReviewReasons: row.batchReviewReasons ?? {},
            } satisfies ReviewInstanceDetailRow),
      ),
    )

/**
 * The decision itself, first writer wins: the round closes exactly once,
 * and the loser of any race - a second reviewer, a withdrawal - is told the
 * round is no longer theirs to close rather than having their word appended
 * to a closed history.
 */
export const completeInstance = (input: {
  tenantId: string
  instanceId: string
  outcome: 'approved' | 'rejected'
}) =>
  db
    .query((k) =>
      k
        .updateTable('ReviewInstance')
        .set({ state: 'completed', outcome: input.outcome, completedAt: sql`now()` })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.instanceId)
        .where('state', '=', 'active')
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export interface ReviewEventRow {
  id: string
  kind: string
  /** where the round stood when this was said; null on round-level events */
  stageId: string | null
  actorId: string | null
  /** who did it, by name: an id in a trail explains nothing to a reader */
  actorName: string | null
  reason: string | null
  comment: string | null
  suggestedPayload: unknown
  recognitionPayload: Record<string, unknown> | null
  recognitionReason: string | null
  createdAt: number
}

export const reviewEventsOf = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewEvent as re')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 're.tenantId').onRef('u.id', '=', 're.actorId'),
        )
        .select([
          're.id',
          're.kind',
          're.stageId',
          're.actorId',
          're.reason',
          're.comment',
          're.suggestedPayload',
          're.recognitionPayload',
          're.recognitionReason',
          'u.displayName as actorName',
        ])
        .select([epoch('re.created_at').as('createdMs')])
        .where('re.tenantId', '=', tenantId)
        .where('re.reviewInstanceId', '=', instanceId)
        .orderBy('re.createdAt')
        .orderBy('re.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): ReviewEventRow => ({
          id: row.id,
          kind: row.kind,
          stageId: row.stageId,
          actorId: row.actorId,
          actorName: row.actorName,
          reason: row.reason,
          comment: row.comment,
          suggestedPayload: row.suggestedPayload ?? null,
          recognitionPayload: row.recognitionPayload,
          recognitionReason: row.recognitionReason,
          createdAt: msOf(row.createdMs),
        })),
      ),
    )

/** the patrol's one write: a round changes state only if it is still where it was read */
export const setInstanceState = (input: {
  tenantId: string
  instanceId: string
  from: 'active' | 'blocked'
  to: 'active' | 'blocked'
  /** why nobody can act, when blocking; cleared on release */
  blockedReason: string | null
  /**
   * the step the caller decided about, when it decided outside the round's
   * own lock. The patrol reads every open round once and then writes them
   * one at a time; a round that moved on in between would otherwise be
   * blocked over a staffing answer belonging to a step it has left.
   */
  at?: { route: string; stageId: string }
}) =>
  db
    .query((k) =>
      k
        .updateTable('ReviewInstance')
        .set({
          state: input.to,
          blockedReason: input.to === 'blocked' ? input.blockedReason : null,
        })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.instanceId)
        .where('state', '=', input.from)
        .$if(input.at !== undefined, (query) =>
          query
            .where('currentRoute', '=', input.at!.route)
            .where('currentStageId', '=', input.at!.stageId),
        )
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

// --- panels -----------------------------------------------------------------
//
// The sitting's rows and nothing else: who constitutes it, who took over a
// seat, who said what. The service owns the arithmetic (when it resolves,
// what a resolution means); these helpers own the races - every claim and
// every conclusion is conditional, and the partial unique indexes are the
// referee of last resort.

/** the round of this claim still running, if one is, taken under lock */
export const openRoundOf = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select(['id', 'origin'])
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .where('state', 'in', [...OPEN_REVIEW_STATES])
        .forUpdate()
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : { id: row.id, origin: row.origin })))

/** the round row itself, taken for update: panel votes serialize on it */
export const lockReviewInstance = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('id', '=', instanceId)
        .forUpdate()
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length > 0))

/**
 * The last determination this round made, if any word in it has.
 *
 * How a later stage inherits what an earlier one decided: the reviewer above
 * opens on what the reviewer below determined, not on the student's original
 * claim, so a correction survives the climb.
 */
export const lastRecognitionOf = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewEvent')
        .select(['recognitionPayload'])
        .where('tenantId', '=', tenantId)
        .where('reviewInstanceId', '=', instanceId)
        .where('recognitionPayload', 'is not', null)
        .orderBy('createdAt', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : ((row as { recognitionPayload: Record<string, unknown> }).recognitionPayload ?? null),
      ),
    )

/**
 * What a claim currently stands on, for deciding whether it can be appealed.
 *
 * Read by entry rather than by round: an administrative record has no round,
 * and it is still a decision somebody may disagree with.
 */
export const appealContextOf = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry as e')
        .innerJoin('BatchParticipant as bp', (join) =>
          join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
        )
        .select([
          'e.id as entryId',
          'e.batchId',
          'e.itemId',
          'e.status',
          'e.source',
          'e.participantId',
          'e.currentRevisionId',
          'e.currentReviewInstanceId',
          'e.currentRecognitionId',
          'bp.userId as subjectUserId',
        ])
        .where('e.tenantId', '=', tenantId)
        .where('e.id', '=', entryId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) => {
        if (row === undefined) return null
        const one = row as Record<string, unknown>
        return {
          entryId: String(one['entryId']),
          batchId: String(one['batchId']),
          itemId: String(one['itemId']),
          status: String(one['status']),
          source: String(one['source']),
          participantId: String(one['participantId']),
          revisionId: one['currentRevisionId'] === null ? null : String(one['currentRevisionId']),
          currentReviewInstanceId:
            one['currentReviewInstanceId'] === null ? null : String(one['currentReviewInstanceId']),
          currentRecognitionId:
            one['currentRecognitionId'] === null ? null : String(one['currentRecognitionId']),
          subjectUserId: String(one['subjectUserId']),
        }
      }),
    )

/** who wrote one filing: the other half of not reviewing your own work */
export const revisionAuthorOf = (tenantId: string, revisionId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryRevision')
        .select(['actorId'])
        .where('tenantId', '=', tenantId)
        .where('id', '=', revisionId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : { actorId: String(row.actorId) })))

/** how one round came to exist, for walking a chain of re-routes */
export const instanceLineageOf = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select(['supersedesInstanceId', 'appealedInstanceId', 'origin'])
        .where('tenantId', '=', tenantId)
        .where('id', '=', instanceId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

/**
 * What one round determined, as the fact it wrote.
 *
 * The round's own determination, not the claim's current one: an appeal
 * inherits the decision it contests even if something later moved the
 * claim's pointer elsewhere.
 */
export const recognitionOfInstance = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryRecognition')
        .select(['values'])
        .where('tenantId', '=', tenantId)
        .where('reviewInstanceId', '=', instanceId)
        .orderBy('createdAt', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : (row.values ?? null))))

/** the determination an open sitting has already frozen, if it has */
export const lockedProposalOf = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewPanel')
        .select(['recognitionPayload', 'recognitionHash'])
        .where('tenantId', '=', tenantId)
        .where('reviewInstanceId', '=', instanceId)
        .where('state', '=', 'open')
        .where('recognitionLockedAt', 'is not', null)
        .limit(1)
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
            },
      ),
    )

/**
 * One filing's evidence, and the form it was written against.
 *
 * Both, because a determination seeded from it has to read the material the
 * way the round reads it: a filing written under an older form is carried
 * forward to the current one when it is submitted, and seeding from the raw
 * older payload would answer a different question than the reviewer is
 * looking at.
 */
export const revisionPayloadOf = (tenantId: string, revisionId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryRevision')
        .select(['payload', 'itemRevisionId'])
        .where('tenantId', '=', tenantId)
        .where('id', '=', revisionId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? { payload: {}, itemRevisionId: null }
          : {
              payload: (row as { payload: unknown }).payload,
              itemRevisionId: String((row as { itemRevisionId: string }).itemRevisionId),
            },
      ),
    )
