import { Effect } from 'effect'
import { type ExpressionBuilder, type InferResult, type SelectQueryBuilder, sql } from 'kysely'
import { db, instant, isoUtc, type Schema } from '../db/sql.ts'
import { heldThroughOpenAsk, mayActOn } from '../review/reviewers-db.ts'
import {
  ACTIVITY_KINDS,
  type ActivityAbout,
  type ActivityKind,
  type Perspective,
} from './activity-kinds.ts'

// What one person did in a round, and what was done about what they filed,
// newest first and in business words (§32.73): the story of their claims as a
// participant, and the acts they personally performed as a reviewer - never
// the shared queue's traffic, and never raw event kinds. A verdict comes from
// the round itself on the participant's side; on the reviewer's an approval is
// one only if it completed its round. Rows about the reader's own claims never
// appear on the reviewer's side, so one act is never told twice.

/** where a row stands in the order: its instant exactly as stored, then what breaks a tie */
export type ActivityKey = readonly [at: string, source: string, id: string]

export interface UserActivityRow {
  readonly id: string
  readonly perspective: Perspective
  readonly kind: ActivityKind
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly subjectName: string | null
  readonly instanceId: string | null
  readonly reason: string | null
  readonly comment: string | null
  /** until when what was asked for could be done */
  readonly dueAt: string | null
  readonly at: string
  /**
   * the same place the keyset needs it. `at` is the wire's millisecond
   * rendering, and comparing a truncated value against a microsecond column
   * drops every row that falls in the gap after the page's last one -
   * siblings written in one transaction included.
   */
  readonly key: ActivityKey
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

export interface ActivityFilter {
  readonly perspectives: readonly Perspective[]
  readonly about?: ActivityAbout | undefined
  readonly itemId?: string | undefined
  /** from this instant on */
  readonly since?: number | undefined
  /** only the latest of each claim's rows, among those the rest lets through */
  readonly latestOfClaim?: boolean | undefined
  /** what comes after this row */
  readonly after?: ActivityKey | undefined
  readonly limit: number
}

/** how soon after a version was written its round began, for the two to be one act */
const HANDED_IN_AT_ONCE = sql`interval '1 minute'`

export const userActivityRows = (
  input: {
    readonly tenantId: string
    readonly batchId: string
    readonly userId: string
    /** the reader's membership row, when they have one */
    readonly participantId: string | null
  } & ActivityFilter,
) => {
  const participantId = input.participantId
  const asParticipant = input.perspectives.includes('participant') && participantId !== null
  const asReviewer = input.perspectives.includes('reviewer')
  if (!asParticipant && !asReviewer) return Effect.succeed([] as readonly UserActivityRow[])
  return db
    .query((k) => {
      // Every branch says the same thirteen things, in the same order. The
      // names stay apart from the source tables' property names (claimId,
      // questionId, sortAt): the entity naming reads the union as its first
      // table's entity and would rewrite an outer reference spelled like one
      // of its properties (docs/notes/kysely.md).
      const noUuid = () => sql<string | null>`null::uuid`
      const noText = () => sql<string | null>`null::text`
      const noTime = () => sql<Date | null>`null::timestamptz`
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
              // what the office wrote is a result, and nobody's draft
              .when('er.source', 'in', ['record', 'import'])
              .then(said('entry-recorded'))
              // written and handed in in one go it is one act, which its
              // round tells - or this row, where no round had to be held
              .when(
                eb.exists(
                  eb
                    .selectFrom('ReviewInstance as sent')
                    .select('sent.id')
                    .whereRef('sent.tenantId', '=', 'er.tenantId')
                    .whereRef('sent.entryId', '=', 'er.entryId')
                    .whereRef('sent.revisionId', '=', 'er.id')
                    .where((of) =>
                      of(
                        'sent.createdAt',
                        '<',
                        sql<Date>`${of.ref('er.createdAt')} + ${HANDED_IN_AT_ONCE}`,
                      ),
                    ),
                ),
              )
              .then(noText())
              .when(
                eb.exists(
                  eb
                    .selectFrom('EntryEvent as passed')
                    .select('passed.id')
                    .whereRef('passed.tenantId', '=', 'er.tenantId')
                    .whereRef('passed.entryId', '=', 'er.entryId')
                    .where('passed.kind', '=', 'auto-approved')
                    .whereRef('passed.createdAt', '>=', 'er.createdAt')
                    .where((of) =>
                      of(
                        'passed.createdAt',
                        '<',
                        sql<Date>`${of.ref('er.createdAt')} + ${HANDED_IN_AT_ONCE}`,
                      ),
                    ),
                ),
              )
              .then(said('entry-submitted'))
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
            noText().as('reason'),
            noText().as('comment'),
            noTime().as('until'),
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
            're.reason as reason',
            're.comment as comment',
            noTime().as('until'),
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
            'ee.reason as reason',
            noText().as('comment'),
            noTime().as('until'),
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
          // the word that ended the round
          .leftJoinLateral(
            (q) =>
              q
                .selectFrom('ReviewEvent as re2')
                .select(['re2.reason', 're2.comment'])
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
            'said.reason as reason',
            'said.comment as comment',
            noTime().as('until'),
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
            noText().as('reason'),
            eb.ref('sr.instructions').$castTo<string | null>().as('comment'),
            eb.ref('sr.dueAt').$castTo<Date | null>().as('until'),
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
            noText().as('reason'),
            noText().as('comment'),
            noTime().as('until'),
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
            noText().as('reason'),
            noText().as('comment'),
            noTime().as('until'),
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
            're.reason as reason',
            're.comment as comment',
            noTime().as('until'),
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
            noText().as('reason'),
            eb.ref('sr.instructions').$castTo<string | null>().as('comment'),
            eb.ref('sr.dueAt').$castTo<Date | null>().as('until'),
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
            noText().as('reason'),
            noText().as('comment'),
            noTime().as('until'),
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
            noText().as('reason'),
            noText().as('comment'),
            noTime().as('until'),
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
            'v.reason as reason',
            'v.comment as comment',
            noTime().as('until'),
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
      const wanted = input.perspectives.flatMap((perspective) =>
        (input.about === undefined
          ? Object.values(ACTIVITY_KINDS[perspective]).flat()
          : ACTIVITY_KINDS[perspective][input.about]
        ).map((kind) => `${perspective}:${kind}`),
      )
      const told = k
        .selectFrom(union.as('activity'))
        .selectAll()
        .where('activity.sortAt', 'is not', null)
        .where(
          (eb) =>
            sql<boolean>`${eb.ref('activity.perspective')} || ':' || ${eb.ref('activity.kind')} = any(${wanted}::text[])`,
        )
        .$if(input.itemId !== undefined, (q) =>
          q.where('activity.questionId', '=', input.itemId ?? ''),
        )
        .$if(input.since !== undefined, (q) =>
          q.where(
            (eb) => sql<boolean>`${eb.ref('activity.sortAt')} >= ${instant(input.since ?? 0)}`,
          ),
        )
      const latest = told
        .distinctOn('activity.claimId')
        .orderBy('activity.claimId')
        .orderBy('activity.sortAt', 'desc')
        .orderBy('activity.source', 'desc')
        .orderBy('activity.id', 'desc')
      return k
        .selectFrom((input.latestOfClaim === true ? latest : told).as('row'))
        .select((eb) => [
          'row.id',
          'row.source',
          'row.perspective',
          'row.kind',
          'row.claimId',
          'row.questionId',
          'row.itemTitle',
          'row.subjectName',
          'row.instanceId',
          'row.reason',
          'row.comment',
          isoUtc(eb.ref('row.sortAt')).as('at'),
          isoUtc(eb.ref('row.until')).$castTo<string | null>().as('untilIso'),
          eb.cast<string>('row.sortAt', 'text').as('exactAt'),
        ])
        .$if(input.after !== undefined, (q) =>
          q.where((eb) => {
            const [at, source, id] = input.after ?? ['', '', '']
            return sql<boolean>`${eb.refTuple('row.sortAt', 'row.source', 'row.id')} < (
              ${at}::timestamptz, ${source}::text, ${id}::uuid)`
          }),
        )
        .orderBy('row.sortAt', 'desc')
        .orderBy('row.source', 'desc')
        .orderBy('row.id', 'desc')
        .limit(input.limit)
        .execute()
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row): UserActivityRow => ({
          id: row.id,
          perspective: row.perspective as Perspective,
          // the kinds are the ones asked for just above
          kind: row.kind as ActivityKind,
          entryId: row.claimId,
          itemId: row.questionId,
          itemTitle: row.itemTitle,
          subjectName: row.subjectName,
          instanceId: row.instanceId,
          reason: row.reason,
          comment: row.comment,
          dueAt: row.untilIso,
          at: row.at,
          key: [row.exactAt, String(row.source), row.id],
        })),
      ),
    )
}
