import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, msOf } from '../db/sql.ts'
import { REVISION_OVERDUE } from '../review/conclusion.ts'
import { OVERDUE_REASON } from '../review/reasons.ts'

// What the settings page reads beside the round's own row: how often each
// reason was used, and what was changed when and by whom.

/** how often each reason was given in this round, by its identity */
export const reasonUsesOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom((eb) =>
          eb
            .selectFrom('ReviewEvent as re')
            .innerJoin('ReviewInstance as ri', (join) =>
              join
                .onRef('ri.tenantId', '=', 're.tenantId')
                .onRef('ri.id', '=', 're.reviewInstanceId'),
            )
            .innerJoin('Entry as e', (join) =>
              join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
            )
            .select('re.reasonId')
            .where('re.tenantId', '=', tenantId)
            .where('e.batchId', '=', batchId)
            .where('re.reasonId', 'is not', null)
            .unionAll(
              eb
                .selectFrom('ReviewVote as v')
                .innerJoin('ReviewPanel as pn', (join) =>
                  join.onRef('pn.tenantId', '=', 'v.tenantId').onRef('pn.id', '=', 'v.panelId'),
                )
                .innerJoin('ReviewInstance as ri', (join) =>
                  join
                    .onRef('ri.tenantId', '=', 'pn.tenantId')
                    .onRef('ri.id', '=', 'pn.reviewInstanceId'),
                )
                .innerJoin('Entry as e', (join) =>
                  join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
                )
                .select('v.reasonId')
                .where('v.tenantId', '=', tenantId)
                .where('e.batchId', '=', batchId)
                .where('v.reasonId', 'is not', null),
            )
            // a claim sent back and not handed in again in time is refused
            // outside any round, in its own log
            .unionAll(
              eb
                .selectFrom('EntryEvent as ee')
                .innerJoin('Entry as e', (join) =>
                  join.onRef('e.tenantId', '=', 'ee.tenantId').onRef('e.id', '=', 'ee.entryId'),
                )
                .select(sql<string | null>`${OVERDUE_REASON.id}::text`.as('reasonId'))
                .where('ee.tenantId', '=', tenantId)
                .where('e.batchId', '=', batchId)
                .where('ee.kind', '=', REVISION_OVERDUE),
            )
            .as('given'),
        )
        .select((eb) => ['given.reasonId', eb.fn.countAll<string>().as('times')])
        .groupBy('given.reasonId')
        .execute(),
    )
    .pipe(
      Effect.map(
        (rows): ReadonlyMap<string, number> =>
          new Map(rows.map((row) => [String(row.reasonId), Number(row.times)])),
      ),
    )

/** one note of the round itself, with the one before it */
export interface RoundNote {
  /** its place among the notes, for asking what came before it */
  readonly id: string
  readonly before: Readonly<Record<string, unknown>> | null
  readonly after: Readonly<Record<string, unknown>>
  readonly at: number
  readonly actorName: string | null
  /** why, where the act had to be explained */
  readonly reason: string | null
}

/** what the round's settings became, latest first, from before a given note on */
export const roundNotes = (
  tenantId: string,
  batchId: string,
  page: { readonly before?: string; readonly limit: number },
) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchStateChange as note')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'note.tenantId').onRef('u.id', '=', 'note.actorId'),
        )
        // the note before it, whichever page that one is on
        .leftJoinLateral(
          (eb) =>
            eb
              .selectFrom('BatchStateChange as earlier')
              .select('earlier.state')
              .whereRef('earlier.tenantId', '=', 'note.tenantId')
              .whereRef('earlier.batchId', '=', 'note.batchId')
              .where('earlier.kind', '=', 'round')
              .whereRef('earlier.id', '<', 'note.id')
              .orderBy('earlier.id', 'desc')
              .limit(1)
              .as('was'),
          (join) => join.onTrue(),
        )
        // written in the same transaction, which is what ties the two
        .leftJoin('BatchLifecycleEvent as le', (join) =>
          join
            .onRef('le.tenantId', '=', 'note.tenantId')
            .onRef('le.batchId', '=', 'note.batchId')
            .onRef('le.createdAt', '=', 'note.beganAt'),
        )
        .select((eb) => [
          eb.cast<string>('note.id', 'text').as('noteId'),
          'was.state as before',
          'note.state as after',
          'u.displayName as actorName',
          'le.reason',
        ])
        .select([epoch('note.recorded_at').as('noted')])
        .where('note.tenantId', '=', tenantId)
        .where('note.batchId', '=', batchId)
        .where('note.kind', '=', 'round')
        .where('note.state', 'is not', null)
        .$if(page.before !== undefined, (query) =>
          query.where('note.id', '<', sql<never>`${page.before}::bigint`),
        )
        .orderBy('note.id', 'desc')
        .limit(page.limit)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): RoundNote => ({
          id: row.noteId,
          before: row.before,
          after: row.after!,
          at: msOf(row.noted),
          actorName: row.actorName,
          reason: row.reason,
        })),
      ),
    )

/** who made the round and when: the first thing ever noted of it */
export const creationOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch as b')
        .leftJoinLateral(
          (eb) =>
            eb
              .selectFrom('BatchStateChange as note')
              .select('note.actorId')
              .whereRef('note.tenantId', '=', 'b.tenantId')
              .whereRef('note.batchId', '=', 'b.id')
              .where('note.kind', '=', 'round')
              .orderBy('note.id')
              .limit(1)
              .as('first'),
          (join) => join.onTrue(),
        )
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'b.tenantId').onRef('u.id', '=', 'first.actorId'),
        )
        .select(['u.displayName as by'])
        .select([epoch('b.created_at').as('made')])
        .where('b.tenantId', '=', tenantId)
        .where('b.id', '=', batchId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) => (row === undefined ? null : { at: msOf(row.made), by: row.by ?? null })),
    )
