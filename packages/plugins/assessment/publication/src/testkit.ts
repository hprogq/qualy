/**
 * What a demonstration needs of this plugin, and the product must never do: a
 * publication put into the past.
 *
 * The copy is the real one, taken from the record of the round as of its
 * moment, so it checks out like any other. Only when it was made and
 * confirmed is said rather than so.
 */

import { Effect } from 'effect'
import { sql } from 'kysely'
import { AssessmentRoundHistory } from '@qualy/plugin-assessment/plugin'
import { transaction } from '@qualy/plugin-database/server'
import { runSql } from '@qualy/plugin-database/testkit'
import type { Audience } from './audience.ts'
import { defaultAudience } from './audience.ts'
import { freeze, type FrozenRound } from './content.ts'
import { insertAccounts, insertPublication } from './server/db.ts'
import { type Timing, timingSaid } from './standing.ts'

export type { Audience } from './audience.ts'
export { mainGroups } from './paper.ts'

export interface PastPublication {
  readonly name: string
  readonly notes: string
  readonly asOf: Date
  readonly madeAt: Date
  /** null leaves it a draft */
  readonly confirmedAt: Date | null
  readonly by: string
  readonly timing: Timing
  readonly audience: (round: FrozenRound, start: Audience) => Audience
}

export const publishInThePast = Effect.fn('publishInThePast')(function* (
  tenantId: string,
  batchId: string,
  past: PastPublication,
) {
  const history = yield* AssessmentRoundHistory
  const { at, position } = yield* history.moment(tenantId, batchId, past.asOf.getTime())
  const taken = freeze(yield* history.read(tenantId, batchId, position))
  if ('unscored' in taken) {
    return yield* Effect.die(new Error(`${String(taken.unscored.length)} people cannot be scored`))
  }
  const { timing } = past
  const told = (value: number | null) => (value === null ? null : new Date(value).toISOString())
  const said = (kind: string, when: Date, details: unknown) =>
    sql`(${tenantId}::uuid, ${kind}, ${past.by}::uuid, ${JSON.stringify(details)}::jsonb, ${when.toISOString()}::timestamptz)`
  return yield* transaction(
    Effect.gen(function* () {
      const audience = past.audience(taken.round, defaultAudience(taken.round))
      const id = yield* insertPublication(tenantId, batchId, {
        name: past.name,
        content: { asOf: at, position, ...taken },
        audience,
        madeBy: past.by,
      })
      yield* insertAccounts(tenantId, id, taken.accounts)
      yield* runSql(sql`
        update assessment_publications
           set notes = ${past.notes}, revision = 2,
               made_at = ${past.madeAt.toISOString()}, created_at = ${past.madeAt.toISOString()},
               updated_at = ${(past.confirmedAt ?? past.madeAt).toISOString()},
               stage_id = ${timing.kind === 'stage' ? timing.stageId : null},
               opens_at = ${timing.kind === 'times' ? told(timing.opensAt) : null},
               closes_at = ${timing.kind === 'times' ? told(timing.closesAt) : null},
               confirmed_at = ${past.confirmedAt?.toISOString() ?? null},
               confirmed_by = ${past.confirmedAt === null ? null : past.by}
         where id = ${id}`)
      const events = [
        said('made', past.madeAt, {
          asOf: new Date(at).toISOString(),
          position,
          contentHash: taken.hash,
          people: taken.accounts.length,
        }),
        ...(past.confirmedAt === null
          ? []
          : [
              said('confirmed', past.confirmedAt, {
                contentHash: taken.hash,
                people: taken.accounts.length,
                audience,
                timing: timingSaid(timing),
              }),
            ]),
      ]
      yield* runSql(sql`
        insert into assessment_publication_events
               (publication_id, tenant_id, kind, actor_id, details, occurred_at)
        select ${id}::uuid, told.* from (values ${sql.join(events)}) told`)
      return id
    }),
  )
})
