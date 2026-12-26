import { Effect } from 'effect'
import type { KeptRoundsRegistration } from '@qualy/plugin-assessment/plugin'
import { type Orm, withDatabase } from '@qualy/plugin-database/server'
import { confirmedCopies, copyOf } from './db.ts'

// What a round's statistics may be read of besides the round itself: every
// publication somebody confirmed, on show or over. A draft is not among them:
// whoever may read statistics is not yet told that there is one.

export const keptPublications: KeptRoundsRegistration<Orm> = {
  bind: Effect.map(withDatabase, (withDb) => ({
    list: (tenantId, batchId) =>
      withDb(confirmedCopies(tenantId, batchId)).pipe(
        Effect.orDie,
        Effect.map((rows) =>
          rows.map(({ id, name, asOf, position, contentHash }) => ({
            id,
            name,
            moment: { at: asOf, position },
            mark: contentHash,
          })),
        ),
      ),
    read: (tenantId, batchId, id) => withDb(copyOf(tenantId, batchId, id)).pipe(Effect.orDie),
  })),
}
