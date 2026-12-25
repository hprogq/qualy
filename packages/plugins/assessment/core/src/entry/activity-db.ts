import { Effect } from 'effect'
import { type ExpressionBuilder, type InferResult, type SelectQueryBuilder, sql } from 'kysely'
import { pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import { db, epoch, isoUtc, type Schema } from '../db/sql.ts'
import { heldThroughOpenAsk, mayActOn } from '../review/reviewers-db.ts'

// What one person did, and what was done about what they filed.

// ---------------------------------------------------------------------------
// The participant's own story (§32.72): what needs their hand now, and what
// has happened to their claims lately. Read models over the append-only
// facts - revisions, events, rounds, asks - never a second table of them.

export interface MyActionRow {
  kind: 'supplement' | 'revision'
  entryId: string
  itemId: string
  itemTitle: string
  at: string
  atMs: number
  who: string | null
  /** whose act it is, so a veiled reader can be told it without the name (§32.85) */
  whoId: string | null
  summary: string | null
  /** until when it can be done; null where no deadline was set */
  dueAt: string | null
}

/** the open asks and the return-for-revision marks standing against this participant */
export const myActionRowsOf = (input: {
  tenantId: string
  batchId: string
  participantId: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewSupplementRequest as sr')
        .innerJoin('ReviewInstance as ri', (join) =>
          join.onRef('ri.tenantId', '=', 'sr.tenantId').onRef('ri.id', '=', 'sr.reviewInstanceId'),
        )
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'sr.tenantId').onRef('u.id', '=', 'sr.requestedBy'),
        )
        .select((eb) => [
          eb.val<'supplement' | 'revision'>('supplement').as('kind'),
          'e.id as entryId',
          'e.itemId as itemId',
          'i.title as itemTitle',
          isoUtc(eb.ref('sr.createdAt')).as('at'),
          epoch('sr.created_at').as('atMs'),
          'u.displayName as who',
          eb.ref('sr.requestedBy').$castTo<string | null>().as('whoId'),
          eb.ref('sr.instructions').$castTo<string | null>().as('summary'),
          isoUtc(eb.ref('sr.dueAt')).$castTo<string | null>().as('dueIso'),
        ])
        .where('sr.tenantId', '=', input.tenantId)
        .where('e.batchId', '=', input.batchId)
        .where('e.participantId', '=', input.participantId)
        .where('sr.status', '=', 'open')
        .where('ri.state', '=', 'awaiting_supplement')
        .unionAll(
          k
            .selectFrom('Entry as e')
            .innerJoin('AssessmentItem as i', (join) =>
              join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
            )
            // the latest return for revision standing against the claim
            .leftJoinLateral(
              (q) =>
                q
                  .selectFrom('EntryEvent as ee')
                  .select(['ee.createdAt', 'ee.reason', 'ee.actorId'])
                  .whereRef('ee.tenantId', '=', 'e.tenantId')
                  .whereRef('ee.entryId', '=', 'e.id')
                  .where('ee.kind', '=', 'revision-required')
                  .orderBy('ee.createdAt', 'desc')
                  .limit(1)
                  .as('ev'),
              (join) => join.onTrue(),
            )
            .leftJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 'e.tenantId').onRef('u.id', '=', 'ev.actorId'),
            )
            .select((eb) => [
              eb.val<'supplement' | 'revision'>('revision').as('kind'),
              'e.id as entryId',
              'e.itemId as itemId',
              'i.title as itemTitle',
              isoUtc(eb.ref('ev.createdAt')).as('at'),
              sql<number | null>`(extract(epoch from ${eb.ref('ev.createdAt')}) * 1000)::float8`.as(
                'atMs',
              ),
              'u.displayName as who',
              'ev.actorId as whoId',
              'ev.reason as summary',
              isoUtc(eb.ref('e.reviseBy')).$castTo<string | null>().as('dueIso'),
            ])
            .where('e.tenantId', '=', input.tenantId)
            .where('e.batchId', '=', input.batchId)
            .where('e.participantId', '=', input.participantId)
            // sent back with time to put it right, it goes on waiting on them
            // while they do: a draft of the revision is not one handed in
            .where((eb) =>
              eb.or([
                eb('e.status', '=', 'needs_revision'),
                eb.and([eb('e.status', '=', 'draft'), eb('e.reviseBy', 'is not', null)]),
              ]),
            ),
        )
        .orderBy('atMs', 'desc')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): MyActionRow => ({
          kind: row.kind,
          entryId: row.entryId,
          itemId: row.itemId,
          itemTitle: row.itemTitle,
          at: row.at,
          atMs: Number(row.atMs),
          who: row.who,
          whoId: row.whoId,
          summary: row.summary,
          dueAt: row.dueIso,
        })),
      ),
    )

export interface UserActivityRow {
  id: string
  source: string
  perspective: 'participant' | 'reviewer'
  kind: string
  entryId: string
  itemId: string
  itemTitle: string
  subjectName: string | null
  instanceId: string | null
  /** whose act the row tells, so a veiled reader loses the name with it (§32.85) */
  actorId: string | null
  actorName: string | null
  reason: string | null
  comment: string | null
  at: string
  atMs: number
  /**
   * the same instant the keyset needs it: exactly as stored. `at` is the
   * wire's millisecond rendering, and comparing a truncated value against
   * a microsecond column drops every row that falls in the gap after the
   * page's last one - siblings written in one transaction included.
   */
  cursorAt: string
}

/** the joins a reviewer's activity branch reads its round through */
type ReviewedRow = ExpressionBuilder<
  Schema & {
    ri: Schema['ReviewInstance']
    er: Schema['EntryRevision']
    bp: Schema['BatchParticipant']
  },
  'ri' | 'er' | 'bp'
>

export const userActivityPage = (input: {
  tenantId: string
  batchId: string
  userId: string
  /** the reader's membership row, when they have one */
  participantId: string | null
  perspectives: readonly ('participant' | 'reviewer')[]
  page: number
  limit: number
}) => {
  const participantId = input.participantId
  const asParticipant = input.perspectives.includes('participant') && participantId !== null
  const asReviewer = input.perspectives.includes('reviewer')
  if (!asParticipant && !asReviewer)
    return Effect.succeed({
      items: [] as readonly UserActivityRow[],
      total: 0,
      page: 1,
      pageSize: input.limit,
      version: '0:0:0',
    })
  return db
    .query(async (k) => {
      // Every branch says the same fourteen things, in the same order. The
      // names stay apart from the source tables' property names (claimId,
      // questionId, byId, sortAt): the entity naming reads the union as its
      // first table's entity and would rewrite an outer reference spelled
      // like one of its properties (docs/notes/kysely.md).
      const noUuid = () => sql<string | null>`null::uuid`
      const noText = () => sql<string | null>`null::text`
      const said = (word: string) => sql<string | null>`${word}::text`

      // The participant's own claims in this round: the claim and its question.
      const ownClaims = () =>
        k
          .selectFrom('Entry as m')
          .innerJoin('AssessmentItem as i', (join) =>
            join.onRef('i.tenantId', '=', 'm.tenantId').onRef('i.id', '=', 'm.itemId'),
          )
          .where('m.tenantId', '=', input.tenantId)
          .where('m.batchId', '=', input.batchId)
          .where('m.participantId', '=', participantId ?? '')
      // Rounds of this round's claims filed by somebody other than the reader.
      const othersRounds = () =>
        k
          .selectFrom('ReviewInstance as ri')
          .innerJoin('EntryRevision as er', (join) =>
            join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
          )
          .innerJoin('Entry as e', (join) =>
            join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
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
          .where('ri.tenantId', '=', input.tenantId)
          .where('e.batchId', '=', input.batchId)
          .where('bp.userId', 'is distinct from', input.userId)

      // The way back in, decided here rather than guessed by the browser
      // (§32.74): a round is this reader's to open only while it is live and
      // the read rule would admit them - the same predicate the queue uses.
      // A finished round yields a plain, unlinked line. The open-ask rule
      // (§32.70) narrows this the same way the round's own reader does:
      // while a round waits for material it belongs to whoever asked, so a
      // colleague handed a link here would have been refused at the door.
      const openDoor = (eb: ReviewedRow) =>
        eb
          .case()
          .when(
            eb.and([
              eb('ri.state', 'in', ['active', 'blocked', 'awaiting_supplement']),
              heldThroughOpenAsk({
                tenantId: eb.ref('ri.tenantId'),
                instanceId: eb.ref('ri.id'),
                state: eb.ref('ri.state'),
                userId: eb.val(input.userId),
              }),
              mayActOn({
                tenantId: eb.val(input.tenantId),
                batchId: eb.val(input.batchId),
                nodeId: eb.ref('ri.currentNodeId'),
                roleIds: eb.ref('ri.currentRoleIds'),
                userId: eb.val(input.userId),
                subjectUserId: eb.ref('bp.userId'),
                actorId: eb.ref('er.actorId'),
                instanceId: eb.ref('ri.id'),
                route: eb.ref('ri.currentRoute'),
              }),
            ]),
          )
          .then(eb.ref('ri.id').$castTo<string | null>())
          .else(noUuid())
          .end()

      const participantBranches = () => [
        ownClaims()
          .innerJoin('EntryRevision as er', (join) =>
            join.onRef('er.tenantId', '=', 'm.tenantId').onRef('er.entryId', '=', 'm.id'),
          )
          .select((eb) => [
            'er.id as id',
            said('revision').as('source'),
            said('participant').as('perspective'),
            eb
              .case()
              .when('er.revisionNo', '=', 1)
              .then(said('entry-created'))
              .else(said('entry-revised'))
              .end()
              .as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('er.createdAt').$castTo<Date | null>().as('sortAt'),
          ]),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          .innerJoin('ReviewEvent as re', (join) =>
            join
              .onRef('re.tenantId', '=', 'ri.tenantId')
              .onRef('re.reviewInstanceId', '=', 'ri.id'),
          )
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 're.tenantId').onRef('u.id', '=', 're.actorId'),
          )
          .select((eb) => [
            're.id as id',
            said('review-event').as('source'),
            said('participant').as('perspective'),
            eb
              .case('re.kind')
              .when('submitted')
              .then(said('entry-submitted'))
              .when('appealed')
              .then(said('appeal-filed'))
              .when('reopened')
              .then(said('review-reopened'))
              .when('escalated')
              .then(said('review-escalated'))
              .when('cancelled-item-voided')
              .then(said('entry-voided-with-item'))
              .end()
              .as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('re.actorId').$castTo<string | null>().as('byId'),
            'u.displayName as actorName',
            're.reason as reason',
            're.comment as comment',
            eb.ref('re.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('re.kind', 'in', [
            'submitted',
            'appealed',
            'reopened',
            'escalated',
            'cancelled-item-voided',
          ]),
        ownClaims()
          .innerJoin('EntryEvent as ee', (join) =>
            join.onRef('ee.tenantId', '=', 'm.tenantId').onRef('ee.entryId', '=', 'm.id'),
          )
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'ee.tenantId').onRef('u.id', '=', 'ee.actorId'),
          )
          .select((eb) => [
            'ee.id as id',
            said('entry-event').as('source'),
            said('participant').as('perspective'),
            eb
              .case('ee.kind')
              .when('withdrawn-by-submitter')
              .then(said('entry-withdrawn'))
              .when('abandoned-by-submitter')
              .then(said('entry-abandoned'))
              .when('voided-by-staff')
              .then(said('entry-voided'))
              .when('revision-required')
              .then(said('revision-required'))
              .when('auto-approved')
              .then(said('review-approved'))
              .when('voided-with-item')
              .then(said('entry-voided-with-item'))
              .when('recognition-corrected')
              .then(said('recognition-corrected'))
              .when('approval-revoked')
              .then(said('approval-revoked'))
              .when('rejection-overturned')
              .then(said('rejection-overturned'))
              // not handed in again in time: a refusal, told as any other
              .when('revision-overdue')
              .then(said('review-rejected'))
              .end()
              .as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('ee.actorId').$castTo<string | null>().as('byId'),
            'u.displayName as actorName',
            'ee.reason as reason',
            noText().as('comment'),
            eb.ref('ee.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('ee.kind', 'in', [
            'withdrawn-by-submitter',
            'abandoned-by-submitter',
            'voided-by-staff',
            'revision-required',
            'auto-approved',
            'voided-with-item',
            'recognition-corrected',
            'approval-revoked',
            'rejection-overturned',
            'revision-overdue',
          ]),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          // the word that ended the round, with whoever said it
          .leftJoinLateral(
            (q) =>
              q
                .selectFrom('ReviewEvent as re2')
                .leftJoin('User as u', (join) =>
                  join.onRef('u.tenantId', '=', 're2.tenantId').onRef('u.id', '=', 're2.actorId'),
                )
                .select([
                  're2.actorId',
                  'u.displayName as speakerName',
                  're2.reason',
                  're2.comment',
                ])
                .whereRef('re2.tenantId', '=', 'ri.tenantId')
                .whereRef('re2.reviewInstanceId', '=', 'ri.id')
                .whereRef('re2.kind', '=', 'ri.outcome')
                .orderBy('re2.createdAt', 'desc')
                .limit(1)
                .as('said'),
            (join) => join.onTrue(),
          )
          .select((eb) => [
            'ri.id as id',
            said('verdict').as('source'),
            said('participant').as('perspective'),
            eb
              .case('ri.outcome')
              .when('approved')
              .then(said('review-approved'))
              .else(said('review-rejected'))
              .end()
              .as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('said.actorId').$castTo<string | null>().as('byId'),
            'said.speakerName as actorName',
            'said.reason as reason',
            'said.comment as comment',
            eb.ref('ri.completedAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('ri.state', '=', 'completed')
          .where('ri.outcome', 'in', ['approved', 'rejected'])
          .where('ri.completedAt', 'is not', null),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'sr.tenantId').onRef('u.id', '=', 'sr.requestedBy'),
          )
          .select((eb) => [
            'sr.id as id',
            said('supp-req').as('source'),
            said('participant').as('perspective'),
            said('supplement-requested').as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('sr.requestedBy').$castTo<string | null>().as('byId'),
            'u.displayName as actorName',
            noText().as('reason'),
            eb.ref('sr.instructions').$castTo<string | null>().as('comment'),
            eb.ref('sr.createdAt').$castTo<Date | null>().as('sortAt'),
          ]),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            'sr.id as id',
            said('supp-ans').as('source'),
            said('participant').as('perspective'),
            said('supplement-submitted').as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('sr.answeredAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.answeredAt', 'is not', null),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'sr.tenantId').onRef('u.id', '=', 'sr.cancelledBy'),
          )
          .select((eb) => [
            'sr.id as id',
            said('supp-cxl').as('source'),
            said('participant').as('perspective'),
            said('supplement-cancelled').as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('sr.cancelledBy').$castTo<string | null>().as('byId'),
            'u.displayName as actorName',
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('sr.cancelledAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.status', '=', 'cancelled')
          .where('sr.cancelledAt', 'is not', null),
      ]

      const reviewerBranches = () => [
        othersRounds()
          .innerJoin('ReviewEvent as re', (join) =>
            join
              .onRef('re.tenantId', '=', 'ri.tenantId')
              .onRef('re.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            're.id as id',
            said('r-event').as('source'),
            said('reviewer').as('perspective'),
            eb
              .case('re.kind')
              .when('approved')
              .then(
                // the last approval of a round that ended approved is the
                // verdict; any earlier one handed the round on
                eb
                  .case()
                  .when(
                    eb.and([
                      eb('ri.state', '=', 'completed'),
                      eb('ri.outcome', '=', 'approved'),
                      eb.not(
                        eb.exists(
                          eb
                            .selectFrom('ReviewEvent as re2')
                            .select('re2.id')
                            .whereRef('re2.tenantId', '=', 're.tenantId')
                            .whereRef('re2.reviewInstanceId', '=', 're.reviewInstanceId')
                            .where('re2.kind', '=', 'approved')
                            .where((later) =>
                              later(
                                later.refTuple('re2.createdAt', 're2.id'),
                                '>',
                                later.refTuple('re.createdAt', 're.id'),
                              ),
                            ),
                        ),
                      ),
                    ]),
                  )
                  .then(said('review-approved'))
                  .else(said('review-stage-approved'))
                  .end(),
              )
              .when('rejected')
              .then(said('review-rejected'))
              .when('escalated')
              .then(said('review-escalated'))
              .when('opinion-rejected')
              .then(said('review-opinion-rejected'))
              // a middle step of the escalation route agreeing: the round
              // went on, the same as a confirmation that hands it on
              .when('opinion-approved')
              .then(said('review-stage-approved'))
              .end()
              .as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            're.reason as reason',
            're.comment as comment',
            eb.ref('re.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('re.actorId', '=', input.userId)
          .where('re.kind', 'in', [
            'approved',
            'rejected',
            'escalated',
            'opinion-approved',
            'opinion-rejected',
          ]),
        othersRounds()
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            'sr.id as id',
            said('r-supp-req').as('source'),
            said('reviewer').as('perspective'),
            said('supplement-requested').as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            eb.ref('sr.instructions').$castTo<string | null>().as('comment'),
            eb.ref('sr.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.requestedBy', '=', input.userId),
        othersRounds()
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            'sr.id as id',
            said('r-supp-cxl').as('source'),
            said('reviewer').as('perspective'),
            said('supplement-cancelled').as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('sr.cancelledAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.cancelledBy', '=', input.userId)
          .where('sr.status', '=', 'cancelled')
          .where('sr.cancelledAt', 'is not', null),
        othersRounds()
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            'sr.id as id',
            said('r-supp-ans').as('source'),
            said('reviewer').as('perspective'),
            said('supplement-answered').as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('sr.answeredAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.requestedBy', '=', input.userId)
          .where('sr.answeredAt', 'is not', null),
        othersRounds()
          .innerJoin('ReviewPanel as pnl', (join) =>
            join
              .onRef('pnl.tenantId', '=', 'ri.tenantId')
              .onRef('pnl.reviewInstanceId', '=', 'ri.id'),
          )
          .innerJoin('ReviewVote as v', (join) =>
            join.onRef('v.tenantId', '=', 'pnl.tenantId').onRef('v.panelId', '=', 'pnl.id'),
          )
          .select((eb) => [
            'v.id as id',
            said('r-vote').as('source'),
            said('reviewer').as('perspective'),
            eb
              .case('v.decision')
              .when('approve')
              .then(said('review-vote-approved'))
              .else(said('review-vote-rejected'))
              .end()
              .as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            'v.reason as reason',
            'v.comment as comment',
            eb.ref('v.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('v.voterUserId', '=', input.userId),
      ]

      // One line type for every branch, read off the first rather than
      // restated; the constraint holds each branch's columns to it.
      type Line = InferResult<ReturnType<typeof participantBranches>[0]>[number]
      // any for the tables: the branches join different ones, and only their
      // output is shared
      type AnyLine = SelectQueryBuilder<any, any, Line>
      const asLine = <B extends AnyLine>(branch: B): AnyLine => branch
      const [first, ...rest] = [
        ...(asParticipant ? participantBranches() : []),
        ...(asReviewer ? reviewerBranches() : []),
      ].map(asLine)
      let union = first!
      for (const branch of rest) union = union.unionAll(branch)
      const activity = () =>
        k.selectFrom(union.as('activity')).where('activity.kind', 'is not', null)
      // A bounded, order-independent fingerprint of the authorized rows,
      // including their ordering and the fields projected by this query.
      // Two seeded 64-bit
      // hashes make accidental collisions negligible without materializing
      // the entire timeline in memory. The surrounding repeatable-read
      // transaction gives the fingerprint and page the same snapshot.
      const counted = await activity()
        .select((eb) => [
          eb.fn.countAll<string>().as('total'),
          sql<string>`coalesce(sum(hashtextextended(to_jsonb(activity)::text, 0)::numeric), 0)::text`.as(
            'fingerprint',
          ),
          sql<string>`coalesce(sum(hashtextextended(to_jsonb(activity)::text, 1)::numeric), 0)::text`.as(
            'fingerprint2',
          ),
        ])
        .executeTakeFirstOrThrow()
      const total = Number(counted.total)
      const window = pageWindow(input.page, input.limit, total)
      const rows = await activity()
        .select((eb) => [
          'activity.id',
          'activity.source',
          'activity.perspective',
          'activity.kind',
          'activity.claimId',
          'activity.questionId',
          'activity.itemTitle',
          'activity.subjectName',
          'activity.instanceId',
          'activity.byId',
          'activity.actorName',
          'activity.reason',
          'activity.comment',
          isoUtc(eb.ref('activity.sortAt')).as('at'),
          sql<number>`(extract(epoch from ${eb.ref('activity.sortAt')}) * 1000)::float8`.as('atMs'),
          eb.cast<string>('activity.sortAt', 'text').as('cursorAt'),
        ])
        .orderBy('activity.sortAt', 'desc')
        .orderBy('activity.source', 'desc')
        .orderBy('activity.id', 'desc')
        .limit(input.limit)
        .offset(window.offset)
        .execute()
      return {
        rows,
        total,
        page: window.page,
        pageSize: input.limit,
        version: `${total}:${counted.fingerprint}:${counted.fingerprint2}`,
      }
    })
    .pipe(
      Effect.map(({ rows, ...pagination }) => ({
        ...pagination,
        items: rows.map((row): UserActivityRow => ({
          id: row.id,
          source: String(row.source),
          perspective: row.perspective as UserActivityRow['perspective'],
          kind: String(row.kind),
          entryId: row.claimId,
          itemId: row.questionId,
          itemTitle: row.itemTitle,
          subjectName: row.subjectName,
          instanceId: row.instanceId,
          actorId: row.byId,
          actorName: row.actorName,
          reason: row.reason,
          comment: row.comment,
          at: row.at,
          atMs: row.atMs,
          cursorAt: row.cursorAt,
        })),
      })),
      (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
    )
}
