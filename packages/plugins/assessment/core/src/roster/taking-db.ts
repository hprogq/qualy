import { Effect } from 'effect'
import { db } from '../db/sql.ts'

// Who takes part in what, as the rosters have it now, for whoever asks from
// outside a round.

/** the rounds going on that somebody is on the roster of */
export const roundsTaking = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant as p')
        .innerJoin('AssessmentBatch as b', (join) =>
          join.onRef('b.tenantId', '=', 'p.tenantId').onRef('b.id', '=', 'p.batchId'),
        )
        .select('b.id')
        .where('p.tenantId', '=', tenantId)
        .where('p.userId', '=', userId)
        .where('p.status', '=', 'active')
        .where('b.status', '=', 'active')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(({ id }) => id)))

/** everybody on the roster of a round, by who they are */
export const peopleOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select('userId')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('status', '=', 'active')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(({ userId }) => userId)))
