import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, isoUtc } from '../db/sql.ts'

// What waits for whoever filed (§32.72, §32.120 ④): what they were asked for,
// what came back to them, and what they have begun and not handed in. Read
// off the append-only facts - revisions, events, rounds, asks - and gone from
// here when it is done, given up or out of time, never for having been seen.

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

export interface MyDraftRow {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly savedAt: string
  /** the question's form as it stands now, which is what handing in is held to */
  readonly asks: unknown
  /** the form it was written under, and how that version names a claim */
  readonly formConfig: unknown
  readonly displayConfig: unknown
  readonly payload: unknown
}

/**
 * What this participant has begun and not handed in, on questions still
 * asked; the latest saved first. A claim sent back to them with time to put
 * it right is told as that while they do (`myActionRowsOf`), and is not one
 * of these.
 */
export const myDraftRowsOf = (input: {
  tenantId: string
  batchId: string
  participantId: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry as e')
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .innerJoin('EntryRevision as er', (join) =>
          join.onRef('er.tenantId', '=', 'e.tenantId').onRef('er.id', '=', 'e.currentRevisionId'),
        )
        .innerJoin('AssessmentItemRevision as ir', (join) =>
          join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
        )
        .innerJoin('AssessmentItemRevision as now', (join) =>
          join.onRef('now.tenantId', '=', 'i.tenantId').onRef('now.id', '=', 'i.currentRevisionId'),
        )
        .select((eb) => [
          'e.id as entryId',
          'e.itemId',
          'i.title as itemTitle',
          isoUtc(eb.ref('er.createdAt')).as('savedIso'),
          'now.formConfig as asks',
          'ir.formConfig',
          'ir.displayConfig',
          'er.payload',
        ])
        .where('e.tenantId', '=', input.tenantId)
        .where('e.batchId', '=', input.batchId)
        .where('e.participantId', '=', input.participantId)
        .where('e.status', '=', 'draft')
        .where('e.reviseBy', 'is', null)
        .where('i.status', '=', 'active')
        .orderBy('er.createdAt', 'desc')
        .orderBy('e.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): MyDraftRow => ({
          entryId: row.entryId,
          itemId: row.itemId,
          itemTitle: row.itemTitle,
          savedAt: row.savedIso,
          asks: row.asks,
          formConfig: row.formConfig,
          displayConfig: row.displayConfig,
          payload: row.payload,
        })),
      ),
    )
