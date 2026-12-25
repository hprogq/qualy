import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, instant, msOf } from '../db/sql.ts'

// What a round's own notes say of who has to be scored again
// (db/baseline/0001_state_changes.sql): the database writes one down for
// every part of a round that changes, in the order the changes were made.

/** a place in the notes of a round, with the time of the note that stands there */
export interface Mark {
  readonly id: string
  readonly at: number
}

/** the last note there is; null for a round nothing was ever noted of */
export const lastMark = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchStateChange')
        .select((eb) => eb.cast<string>('id', 'text').as('note'))
        .select(epoch('recorded_at').as('noted'))
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .orderBy('recordedAt', 'desc')
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): Mark | null =>
        row === undefined ? null : { id: row.note, at: msOf(row.noted) },
      ),
    )

/** the parts of a round an account is worked out from */
const SCORED_KINDS = ['group', 'item', 'participant', 'entry']

export interface ChangedSince {
  /** a question or a group changed, which is everybody's account */
  readonly everybody: boolean
  readonly people: readonly string[]
}

/**
 * Whose accounts a round's changes since a mark are about; null where there
 * are none. `mark` is null for a round nothing had been noted of
 * when it was last looked at.
 */
export const changedSince = (tenantId: string, batchId: string, mark: Mark | null) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchStateChange')
        .select([
          'kind',
          sql<string>`case kind when 'participant' then subject_id::text
                                when 'entry' then state->>'participant' end`.as('whose'),
        ])
        .distinct()
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('kind', 'in', SCORED_KINDS)
        .$if(mark !== null, (query) =>
          query
            .where('id', '>', sql<never>`${mark!.id}::bigint`)
            // the time is what the index is in order of; one operation has one
            // time, and the number tells its notes apart
            .where('recordedAt', '>=', instant(mark!.at)),
        )
        .execute(),
    )
    .pipe(
      Effect.map((rows): ChangedSince | null =>
        rows.length === 0
          ? null
          : {
              // a claim that is gone says no longer whose it was
              everybody: rows.some(
                ({ kind, whose }) => kind === 'item' || kind === 'group' || whose === null,
              ),
              people: rows.flatMap(({ whose }) => (whose === null ? [] : [whose])),
            },
      ),
    )

/** the people on the roster now; of some of them, where these are named */
export const membersOf = (tenantId: string, batchId: string, only?: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('status', '=', 'active')
        .$if(only !== undefined, (query) =>
          query.where((eb) => eb('id', '=', eb.fn.any(sql<string[]>`${only}::uuid[]`))),
        )
        .orderBy('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(({ id }) => id)))
