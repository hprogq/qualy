import { Clock, Effect } from 'effect'
import { sql } from 'kysely'
import { BadRequest } from '@qualy/api-kit/schema'
import { daysUpTo, isZone } from '@qualy/date-format/days'
import { db } from '../db.ts'
import type { ProvidersDeps } from './deps.ts'

// How each way in has been used lately: how often somebody came in through it
// and how often that failed, day by day on the calendar of whoever reads it,
// and what the failures were for. Counts and nothing else: who it was is the
// trail's to tell, and takes the permission to read that.

/** as many days as are told of */
export const ACTIVITY_DAYS = 30

const attempts = (tenantId: string, days: readonly number[]) =>
  db.query((k) =>
    k
      .selectFrom((from) =>
        from
          .selectFrom('SignInEvent')
          .where('tenantId', '=', tenantId)
          .where('occurredAt', '>=', new Date(days[0]!))
          .select((eb) => [
            'providerId as door',
            'reasonCode as reason',
            eb.ref('outcome').$castTo<'success' | 'failure'>().as('outcome'),
            sql<number>`width_bucket(
              extract(epoch from ${eb.ref('occurredAt')})::float8,
              ${days.map((at) => at / 1000)}::float8[]
            ) - 1`.as('day'),
          ])
          .as('attempt'),
      )
      .select([
        'attempt.door',
        'attempt.reason',
        'attempt.outcome',
        'attempt.day',
        sql<number>`count(*)::int`.as('times'),
      ])
      .groupBy(['attempt.door', 'attempt.reason', 'attempt.outcome', 'attempt.day'])
      .execute(),
  )

/** how many different people came in through each door */
const people = (tenantId: string, since: number) =>
  db.query((k) =>
    k
      .selectFrom('SignInEvent')
      .where('tenantId', '=', tenantId)
      .where('occurredAt', '>=', new Date(since))
      .where('outcome', '=', 'success')
      .select([
        'providerId as door',
        sql<number>`count(distinct ${sql.ref('userId')})::int`.as('people'),
      ])
      .groupBy('providerId')
      .execute(),
  )

export const makeProviderActivity = ({ withDb }: ProvidersDeps) => ({
  /** every door that was tried in the last days; one that was not is not among them */
  activity: Effect.fn('Iam.providers.activity')(function* (tenantId: string, zone: string) {
    if (!isZone(zone)) return yield* new BadRequest({ message: `not a time zone: ${zone}` })
    const days = daysUpTo(yield* Clock.currentTimeMillis, ACTIVITY_DAYS, zone)
    const { rows, came } = yield* withDb(
      Effect.all({ rows: attempts(tenantId, days), came: people(tenantId, days[0]!) }),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    return {
      starts: days.slice(0, -1),
      doors: [...new Set(rows.map((row) => row.door))].map((providerId) => {
        const mine = rows.filter((row) => row.door === providerId)
        const onDay = Array.from({ length: ACTIVITY_DAYS }, () => ({ succeeded: 0, failed: 0 }))
        const reasons = new Map<string, number>()
        for (const row of mine) {
          const day = onDay[row.day]
          if (day === undefined) continue
          if (row.outcome === 'success') day.succeeded += row.times
          else {
            day.failed += row.times
            const reason = row.reason ?? ''
            reasons.set(reason, (reasons.get(reason) ?? 0) + row.times)
          }
        }
        return {
          providerId,
          people: came.find((row) => row.door === providerId)?.people ?? 0,
          days: onDay,
          reasons: [...reasons]
            .map(([reason, times]) => ({ reason, times }))
            .toSorted((a, b) => b.times - a.times),
        }
      }),
    }
  }),
})
