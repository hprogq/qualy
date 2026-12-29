import { Effect } from 'effect'
import { db } from '../db/sql.ts'

// Who takes part in a round, as its roster has it now, for whoever asks from
// outside of it.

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
