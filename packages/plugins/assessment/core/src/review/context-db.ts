import { Effect } from 'effect'
import { type Expression, sql } from 'kysely'
import { db, epoch, msOf } from '../db/sql.ts'

// What a reviewer sees beside the claim: what else was filed, what was
// concluded before, and what this desk decided today.

/** one claim beside the judged one: what it says and where it stands */
export interface SiblingEntryRow {
  entryId: string
  status: string
  /** the latest revision's answers; null for a claim never yet written */
  payload: unknown
  /** the form those answers were filed under, for the labels */
  formConfig: unknown
  displayConfig: unknown
}

/**
 * Every claim this participant holds on this question, the judged one
 * included. Read from each entry's own latest revision - what the person
 * has said, not what some round froze - because the aside answers "what
 * else are they claiming here", which is a present-tense question.
 */
export const siblingEntries = (tenantId: string, itemId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry as e')
        .leftJoin('EntryRevision as er', (join) =>
          join.onRef('er.tenantId', '=', 'e.tenantId').onRef('er.id', '=', 'e.currentRevisionId'),
        )
        .leftJoin('AssessmentItemRevision as ir', (join) =>
          join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
        )
        .select(['e.id as entryId', 'e.status', 'er.payload', 'ir.formConfig', 'ir.displayConfig'])
        .where('e.tenantId', '=', tenantId)
        .where('e.itemId', '=', itemId)
        .where('e.participantId', '=', participantId)
        // Only what has been handed in. A draft is the participant's own
        // desk: it has never been submitted, and a reviewer reading it would
        // be reading something nobody showed them. Voided claims left the
        // paper entirely.
        .where('e.status', 'not in', ['voided', 'draft'])
        .orderBy('e.createdAt')
        .orderBy('e.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): SiblingEntryRow => ({
          entryId: row.entryId,
          status: row.status,
          payload: row.payload ?? null,
          formConfig: row.formConfig ?? null,
          displayConfig: row.displayConfig ?? null,
        })),
      ),
    )

/** one claim beside the judged one, whole: the version handed in and its form */
export interface SiblingFilingRow {
  entryId: string
  status: string
  itemType: string
  formConfig: unknown
  revisionNo: number
  payload: unknown
  note: string | null
  submittedAt: number
}

/**
 * A claim on the same question by the same participant, read whole for the
 * reviewer comparing it with the judged one. The version shown is the one
 * last handed in, never the owner's working copy, and only for claims the
 * sibling strip lists: drafts and voided claims answer nothing.
 */
export const siblingFilingOf = (input: {
  tenantId: string
  entryId: string
  itemId: string
  participantId: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry as e')
        .innerJoin('EntryRevision as er', (join) =>
          join
            .onRef('er.tenantId', '=', 'e.tenantId')
            .onRef('er.id', '=', 'e.lastSubmittedRevisionId'),
        )
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .leftJoin('AssessmentItemRevision as ir', (join) =>
          join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
        )
        .select([
          'e.id as entryId',
          'e.status',
          'i.itemType',
          'ir.formConfig',
          'er.revisionNo',
          'er.payload',
          'er.note',
          epoch('er.created_at').as('createdMs'),
        ])
        .where('e.tenantId', '=', input.tenantId)
        .where('e.id', '=', input.entryId)
        .where('e.itemId', '=', input.itemId)
        .where('e.participantId', '=', input.participantId)
        .where('e.status', 'not in', ['voided', 'draft'])
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): SiblingFilingRow | null =>
        row === undefined
          ? null
          : {
              entryId: row.entryId,
              status: row.status,
              itemType: row.itemType,
              formConfig: row.formConfig ?? null,
              revisionNo: row.revisionNo,
              payload: row.payload ?? null,
              note: row.note ?? null,
              submittedAt: msOf(row.createdMs),
            },
      ),
    )

/** how the round before this one ended, with the word that ended it */
/**
 * The version filed just before the judged one, with the form it answered.
 *
 * Served with the review rather than fetched after it: the workbench opens
 * with the comparison on, and a comparison that arrives a request later
 * flashes into a page the reviewer is already reading. Its own form, not the
 * judged one's - the question may have changed between versions.
 */
export const revisionBefore = (tenantId: string, entryId: string, beforeRevisionNo: number) =>
  db.query((k) =>
    k
      .selectFrom('EntryRevision as er')
      .innerJoin('AssessmentItemRevision as ir', (join) =>
        join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
      )
      .select(['er.id', 'er.revisionNo', 'er.payload', 'ir.formConfig'])
      .where('er.tenantId', '=', tenantId)
      .where('er.entryId', '=', entryId)
      .where('er.revisionNo', '<', beforeRevisionNo)
      .orderBy('er.revisionNo', 'desc')
      .limit(1)
      .executeTakeFirst(),
  )

export interface PreviousConclusionRow {
  roundNo: number
  kind: string
  reason: string | null
  comment: string | null
  /** who said it, so a reader kept from judges' names still reads their own */
  actorId: string | null
  actorName: string | null
  createdAt: number
}

/**
 * Earlier rounds, one row per ROUND, never per event.
 *
 * This used to be an event query with a whitelist of "conclusion kinds",
 * and a round that ended a way the list did not name - a policy re-route,
 * most recently - vanished from the workbench whole: the summary skipped to
 * the round before it and presented that one's reasons as "the previous
 * round". The round is the unit a reviewer reasons about, so the question
 * is asked of review_instances: every earlier round exists exactly once
 * here, and its concluding word is whatever its last event was - a kind
 * nobody taught the display yet still shows up as a round that ended.
 */
const roundSummaries = (tenantId: string, entryId: string, beforeRound: number) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as ri')
        .leftJoinLateral(
          (eb) =>
            eb
              .selectFrom('ReviewEvent as re')
              .select(['re.kind', 're.reason', 're.comment', 're.actorId'])
              .whereRef('re.tenantId', '=', 'ri.tenantId')
              .whereRef('re.reviewInstanceId', '=', 'ri.id')
              .orderBy('re.createdAt', 'desc')
              .orderBy('re.id', 'desc')
              .limit(1)
              .as('last'),
          (join) => join.onTrue(),
        )
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'ri.tenantId').onRef('u.id', '=', 'last.actorId'),
        )
        .select([
          'ri.roundNo',
          'ri.outcome',
          'last.kind',
          'last.reason',
          'last.comment',
          'last.actorId',
          'u.displayName as actorName',
        ])
        .select([
          sql<
            number | null
          >`(extract(epoch from coalesce(ri.completed_at, ri.created_at)) * 1000)::float8`.as(
            'endedMs',
          ),
        ])
        .where('ri.tenantId', '=', tenantId)
        .where('ri.entryId', '=', entryId)
        .where('ri.roundNo', '<', beforeRound)
        .orderBy('ri.roundNo', 'desc')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): PreviousConclusionRow => ({
          roundNo: row.roundNo,
          // the last event is the concluding word; a round somehow bare of
          // events still reports how it ended rather than vanishing
          kind: row.kind ?? row.outcome ?? 'completed',
          reason: row.reason ?? null,
          comment: row.comment ?? null,
          actorId: row.actorId ?? null,
          actorName: row.actorName,
          createdAt: msOf(row.endedMs),
        })),
      ),
    )

/** the round just before this one - exactly the one, whatever ended it */
export const previousConclusion = (tenantId: string, entryId: string, beforeRound: number) =>
  roundSummaries(tenantId, entryId, beforeRound).pipe(Effect.map((rows) => rows[0] ?? null))

/**
 * How every earlier round of this claim ended, newest first: one line per
 * round - a reviewer looking at a fifth submission wants to know whether
 * the same thing has been asked for three times, and a round must never be
 * missing from that count because of how it happened to end.
 */
export const earlierConclusions = (tenantId: string, entryId: string, beforeRound: number) =>
  roundSummaries(tenantId, entryId, beforeRound).pipe(
    Effect.map((rows) =>
      rows.map((row) => ({
        roundNo: row.roundNo,
        kind: row.kind,
        reason: row.reason,
        actorId: row.actorId,
        actorName: row.actorName,
        at: row.createdAt,
      })),
    ),
  )

/** the event kinds a day's work counts: every word a reviewer said on a round */
const DECIDING_KINDS = [
  'approved',
  'rejected',
  'escalated',
  'opinion-approved',
  'opinion-rejected',
  'comment',
  'recommend-approve',
  'recommend-reject',
]

/** A calendar date includes both occurrences of a repeated local midnight. */
const onTodayIn = (createdAt: Expression<Date>, timezone: string) =>
  sql<boolean>`(${createdAt} at time zone ${timezone})::date = (now() at time zone ${timezone})::date`

/**
 * Decisions this person recorded on this batch today, on the batch's own
 * calendar. "Today" is the batch timezone's day, not the server's: the
 * counter greets whoever sits down in the morning, and mornings are local.
 */
export const decisionsToday = (input: {
  tenantId: string
  batchId: string
  userId: string
  timezone: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewEvent as re')
        .innerJoin('ReviewInstance as ri', (join) =>
          join.onRef('ri.tenantId', '=', 're.tenantId').onRef('ri.id', '=', 're.reviewInstanceId'),
        )
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('re.tenantId', '=', input.tenantId)
        .where('e.batchId', '=', input.batchId)
        .where('re.actorId', '=', input.userId)
        .where('re.kind', 'in', DECIDING_KINDS)
        .where((eb) => onTodayIn(eb.ref('re.createdAt'), input.timezone))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.count)))

/**
 * Panel votes this person cast on this batch today - counted beside the
 * event-shaped decisions, because a vote deliberately writes no event of
 * its own until its sitting concludes, and thirty filings judged in a
 * morning must not greet their judge as zero.
 */
export const votesToday = (input: {
  tenantId: string
  batchId: string
  userId: string
  timezone: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewVote as v')
        .innerJoin('ReviewPanel as p', (join) =>
          join.onRef('p.tenantId', '=', 'v.tenantId').onRef('p.id', '=', 'v.panelId'),
        )
        .innerJoin('ReviewInstance as ri', (join) =>
          join.onRef('ri.tenantId', '=', 'p.tenantId').onRef('ri.id', '=', 'p.reviewInstanceId'),
        )
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('v.tenantId', '=', input.tenantId)
        .where('e.batchId', '=', input.batchId)
        .where('v.voterUserId', '=', input.userId)
        .where((eb) => onTodayIn(eb.ref('v.createdAt'), input.timezone))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.count)))

/** the group a question adds into, for the aside that says what it may total */
export const scoreGroupOf = (tenantId: string, groupId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ScoreGroup')
        .select((eb) => ['name', eb.cast<string | null>('cap', 'text').as('cap')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', groupId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : { name: row.name, cap: row.cap === null ? null : String(row.cap) },
      ),
    )
