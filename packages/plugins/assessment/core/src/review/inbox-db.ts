import { Effect } from 'effect'
import { type Expression, expressionBuilder } from 'kysely'
import { jsonArrayFrom } from 'kysely/helpers/postgres'
import { db, epoch, type Schema, uuids } from '../db/sql.ts'
import { atHeldNode, mayActOn, roundActor } from './reviewers-db.ts'

// What waits for a reviewer.

export interface InboxRow {
  instanceId: string
  entryId: string
  batchId: string
  batchName: string
  itemId: string
  itemTitle: string
  participantId: string
  participantName: string
  businessNo: string | null
  unitId: string | null
  unitName: string | null
  roundNo: number
  route: 'normal' | 'escalation'
  /** the judged revision's answers, for the service to project into columns */
  payload: unknown
  /** the form those answers were filed under, for the labels */
  formConfig: unknown
  displayConfig: unknown
  attachmentCount: number
  /** whether the person who filed answered an ask for more from this round */
  supplemented: boolean
  submittedAt: number
  submittedAtIso: string
}

/**
 * A round in the queue whose reviewer asked for more and was answered: it is
 * back in the queue, and the answer is what to read first.
 */
export const answeredAsk = (r: {
  readonly tenantId: Expression<string>
  readonly instanceId: Expression<string>
}) => {
  const eb = expressionBuilder<Schema>()
  return eb.exists(
    eb
      .selectFrom('ReviewSupplementRequest as ask')
      .select('ask.id')
      .where('ask.tenantId', '=', r.tenantId)
      .where('ask.reviewInstanceId', '=', r.instanceId)
      .where('ask.status', '=', 'answered'),
  )
}

/** the batches that currently hold work in this tenant, for the gate to sort */
export const activeReviewBatches = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as ri')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .select(['e.batchId'])
        .distinct()
        .where('ri.tenantId', '=', tenantId)
        .where('ri.state', '=', 'active')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.batchId)))

/**
 * How much is waiting for this reader in each of these rounds.
 *
 * The same composition the queue itself is drawn with - stage membership,
 * independence, a seat - counted rather than listed and grouped by round,
 * so a screen showing several rounds at once asks once instead of once per
 * round. A round with nothing waiting has no row: a caller reads a missing
 * round as nought, and tells that apart from "not a judge here" by asking
 * the round's own authority, which is a different question from this one.
 */
export const reviewsWaitingByBatchOf = (input: {
  tenantId: string
  userId: string
  batchIds: readonly string[]
}) =>
  input.batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; waiting: number }[])
    : db
        .query((k) =>
          k
            .selectFrom('ReviewInstance as ri')
            .innerJoin('Entry as e', (join) =>
              join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
            )
            .innerJoin('BatchParticipant as bp', (join) =>
              join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
            )
            .innerJoin('EntryRevision as er', (join) =>
              join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
            )
            .select((eb) => ['e.batchId', eb.fn.countAll<string>().as('waiting')])
            .where('ri.tenantId', '=', input.tenantId)
            .where((eb) => eb('e.batchId', '=', eb.fn.any(uuids(input.batchIds))))
            .where('ri.state', '=', 'active')
            .where((eb) => atHeldNode(input.tenantId, input.userId, eb.ref('ri.currentNodeId')))
            .where((eb) => mayActOn(roundActor(eb, input.tenantId, input.userId)))
            .groupBy('e.batchId')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({ batchId: row.batchId, waiting: Number(row.waiting) })),
          ),
        )

/**
 * One reviewer's queue, oldest first: every active round whose stage the
 * caller may judge, in batches where judging is open now. Pull model - the
 * stage names roles, never a person, so nothing here is assigned, only
 * answered.
 */
export const inboxQuery = (
  k: Parameters<Parameters<typeof db.query>[0]>[0],
  input: {
    tenantId: string
    userId: string
    batchIds: readonly string[]
  },
) => {
  return k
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
    .innerJoin('AssessmentItemRevision as ir', (join) =>
      join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
    )
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )
    .select([
      'ri.id as instanceId',
      'ri.entryId',
      'ri.roundNo',
      'ri.currentRoute',
      'e.batchId',
      'b.name as batchName',
      'e.itemId',
      'bp.id as participantId',
      'i.title as itemTitle',
      'su.displayName as participantName',
      'su.businessNo',
      'un.id as unitId',
      'un.name as unitName',
      'er.payload',
      'ir.formConfig',
      'ir.displayConfig',
    ])
    .select((eb) => [
      epoch('ri.created_at').as('submittedMs'),
      eb.cast<string>('ri.createdAt', 'text').as('submittedIso'),
      answeredAsk({ tenantId: eb.ref('ri.tenantId'), instanceId: eb.ref('ri.id') }).as(
        'supplemented',
      ),
      eb
        .selectFrom('EntryRevisionAttachment as era')
        .select((count) => count.fn.countAll<string>().as('n'))
        .whereRef('era.tenantId', '=', 'ri.tenantId')
        .whereRef('era.revisionId', '=', 'ri.revisionId')
        .as('attachmentCount'),
    ])
    .where('ri.tenantId', '=', input.tenantId)
    .where('ri.state', '=', 'active')
    .where((eb) =>
      input.batchIds.length === 0
        ? eb.lit(false)
        : eb('e.batchId', '=', eb.fn.any(uuids(input.batchIds))),
    )
    .where((eb) => atHeldNode(input.tenantId, input.userId, eb.ref('ri.currentNodeId')))
    .where((eb) => mayActOn(roundActor(eb, input.tenantId, input.userId)))
}

/** one outstanding ask, as the reviewer's own list of them reads it */
export interface AwaitingRow {
  requestId: string
  instanceId: string
  entryId: string
  requestNo: number
  /** open: still with the participant. answered: back here, not yet judged. */
  status: 'open' | 'answered'
  participantName: string
  businessNo: string | null
  itemTitle: string
  /** the labels of what was asked for, for the one line that says it */
  asks: readonly string[]
  requestedAt: number
  requestedAtIso: string
  answeredAt: number | null
}

/**
 * What this reviewer's step is waiting on somebody else for (§32.65 ⑤).
 *
 * Two kinds of row, and they are the same fact at two moments: an ask still
 * with the person who filed, and one they have answered - which puts the
 * round back in the ordinary queue, where it would otherwise arrive looking
 * like any other and give no sign that it is the answer to a question this
 * step asked.
 *
 * Standing is the same `mayReview` the queue asks, not "requests I made":
 * a step is held by whoever holds the role there, so a colleague's ask is
 * this reviewer's business too.
 */
/**
 * The reviewer branch of the overview (§32.73): the queue by score group,
 * and the reviewer's own answered asks with who answered - enough for the
 * desk to say a second line under each row, not a list endpoint.
 */
export const reviewerDeskOf = (input: { tenantId: string; batchId: string; userId: string }) =>
  db
    .query((k) => {
      const myRounds = () =>
        k
          .selectFrom('ReviewInstance as ri')
          .innerJoin('Entry as e', (join) =>
            join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
          )
          .innerJoin('AssessmentItem as i', (join) =>
            join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
          )
          .innerJoin('BatchParticipant as bp', (join) =>
            join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
          )
          .innerJoin('EntryRevision as er', (join) =>
            join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
          )
          .where('ri.tenantId', '=', input.tenantId)
          .where('e.batchId', '=', input.batchId)
          .where((eb) => atHeldNode(input.tenantId, input.userId, eb.ref('ri.currentNodeId')))
          .where((eb) => mayActOn(roundActor(eb, input.tenantId, input.userId)))
      return k
        .selectNoFrom(() => [
          jsonArrayFrom(
            myRounds()
              .innerJoin('ScoreGroup as sg', (join) =>
                join.onRef('sg.tenantId', '=', 'i.tenantId').onRef('sg.id', '=', 'i.scoreGroupId'),
              )
              .select((eb) => ['sg.name', eb.cast<number>(eb.fn.countAll(), 'integer').as('count')])
              .where('ri.state', '=', 'active')
              .groupBy('sg.name')
              .orderBy('count', 'desc')
              .orderBy('sg.name'),
          ).as('queueGroups'),
          jsonArrayFrom(
            myRounds()
              .innerJoin('ReviewSupplementRequest as sr', (join) =>
                join
                  .onRef('sr.tenantId', '=', 'ri.tenantId')
                  .onRef('sr.reviewInstanceId', '=', 'ri.id'),
              )
              .innerJoin('User as su', (join) =>
                join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
              )
              .select(['su.displayName as who', 'i.title as itemTitle', 'sr.answeredAt'])
              .where('sr.requestedBy', '=', input.userId)
              .where('sr.status', '=', 'answered')
              .where('ri.state', 'in', ['active', 'blocked'])
              .orderBy('sr.answeredAt', 'desc'),
          ).as('answeredAsks'),
        ])
        .executeTakeFirstOrThrow()
    })
    .pipe(
      Effect.map((row) => ({
        pendingCount: row.queueGroups.reduce((sum, group) => sum + group.count, 0),
        answeredAskCount: row.answeredAsks.length,
        queueGroups: row.queueGroups.map((group) => ({ name: group.name, count: group.count })),
        answeredAsks: row.answeredAsks.map((ask) => ({ who: ask.who, itemTitle: ask.itemTitle })),
      })),
    )

export const awaitingQuery = (
  k: Parameters<Parameters<typeof db.query>[0]>[0],
  input: {
    tenantId: string
    userId: string
    batchId: string
  },
) => {
  return k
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
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
    )
    .innerJoin('User as su', (join) =>
      join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
    )
    .innerJoin('EntryRevision as er', (join) =>
      join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
    )
    .select([
      'sr.id as requestId',
      'sr.reviewInstanceId as instanceId',
      'ri.entryId',
      'sr.requestNo',
      'sr.status',
      'sr.requirements',
      'su.displayName as participantName',
      'su.businessNo',
      'i.title as itemTitle',
    ])
    .select((eb) => [
      epoch('sr.created_at').as('requestedMs'),
      eb.cast<string>('sr.createdAt', 'text').as('requestedIso'),
      epoch('sr.answered_at').as('answeredMs'),
    ])
    .where('sr.tenantId', '=', input.tenantId)
    .where('e.batchId', '=', input.batchId)
    .where((eb) =>
      eb.or([
        // an open ask is one reviewer's unfinished business, not the
        // stage's: only its sender is waiting on it (§32.70)
        eb.and([
          eb('sr.status', '=', 'open'),
          eb('ri.state', '=', 'awaiting_supplement'),
          eb('sr.requestedBy', '=', input.userId),
        ]),
        // answered, and the round it belongs to is back open here -
        // back in the shared pool, so every eligible reviewer sees it
        eb.and([eb('sr.status', '=', 'answered'), eb('ri.state', 'in', ['active', 'blocked'])]),
      ]),
    )
    .where((eb) => atHeldNode(input.tenantId, input.userId, eb.ref('ri.currentNodeId')))
    .where((eb) => mayActOn(roundActor(eb, input.tenantId, input.userId)))
}
