import { Effect } from 'effect'
import type { Metered } from '@qualy/allowance-contract/plugin'
import { withDatabase } from '@qualy/plugin-database/server'
import { db } from './db.ts'

/** the living accounts of people, whatever they may do; the system account is nobody */
const peopleOf = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User as u')
        .innerJoin('UserType as t', (join) =>
          join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
        )
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('u.tenantId', '=', tenantId)
        .where('u.deletedAt', 'is', null)
        .where('t.isSystem', '=', false)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => BigInt(row.count)))

/** how many people an institution has, for whoever looks after the institutions */
export const peopleMeter = Effect.map(withDatabase, (withDb): Metered => ({
  used: (tenantId) => withDb(peopleOf(tenantId)).pipe(Effect.orDie),
}))
