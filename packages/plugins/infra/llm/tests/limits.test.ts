import { Effect, Exit, Layer } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { OwnLimits } from '@qualy/allowance-contract'
import { serviceLayer as limitsLayer } from '@qualy/plugin-allowances/server'
import { entities as limitEntities } from '@qualy/plugin-allowances/db'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import { AI_CREDITS, meteredFor, shareOf } from '../src/server/calls.ts'
import { creditMicros, LlmConfig } from '../src/server/config.ts'
import { entities } from '../src/db/entities.ts'
import { testSettings } from '../src/testkit/index.ts'

// What an institution uses, and the limits it may be given of its own: the
// same numbers for whoever looks after the institutions as for the gateway
// that holds them to it.

const DAY = 86_400_000
const settings = testSettings({
  budgets: {
    callMicros: creditMicros(200),
    tenantMicros: creditMicros(1_000),
    personMicros: creditMicros(100),
    tenantWindowDays: 30,
  },
})

describe.skipIf(!postgresAvailable)('what an institution may use of AI', () => {
  let context: TestContext
  beforeAll(async () => {
    context = await createTestContext('llm-limits')
  })
  afterAll(async () => {
    await context?.dispose()
  })

  const run = async <A, E>(effect: Effect.Effect<A, E, any>): Promise<A> => {
    const exit = await Effect.runPromiseExit(
      Effect.provide(
        effect,
        limitsLayer.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              databaseFor(context.url, { entities: [...entities, ...limitEntities] }),
              Layer.succeed(LlmConfig, settings),
            ),
          ),
        ),
      ) as Effect.Effect<A, E>,
    )
    if (Exit.isSuccess(exit)) return exit.value
    throw exit.cause
  }

  it('is a share of what it was given, and begins anew with it', () =>
    run(
      Effect.gen(function* () {
        const limits = yield* OwnLimits
        const institution = (slug: string) =>
          Effect.map(
            runSql<{ id: string }>(
              sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`,
            ),
            ({ rows }) => rows[0]!.id,
          )
        const one = yield* institution('one')
        const other = yield* institution('other')
        const person = '00000000-0000-7000-8000-000000000001'
        const used = (tenantId: string, credits: number, daysAgo: number) =>
          runSql(sql`
            insert into llm_calls (tenant_id, user_id, purpose, data_class, profile, status,
              reserved_cost_micros, cost_micros, reserved_credit_micros, credit_micros,
              created_at, settled_at)
            values (${tenantId}, ${person}, 'test', 'synthetic', 'p', 'succeeded', 1, 1,
              ${credits * 1e6}, ${credits * 1e6}, now() - make_interval(days => ${daysAgo}), now())`)
        for (const id of [one, other]) {
          yield* used(id, 50, 40)
          yield* used(id, 40, 2)
        }
        const now = Date.now()
        const share = (tenantId: string, userId?: string) =>
          Effect.map(
            shareOf(settings, { tenantId, ...(userId && { userId }) }, now + 1_000),
            ({ used }) => used,
          )
        expect(yield* share(one)).toBe(4)
        expect(yield* share(one, person)).toBe(40)

        yield* limits.give(one, { meter: AI_CREDITS, of: 'tenant' }, creditMicros(400))
        yield* limits.give(one, { meter: AI_CREDITS, of: 'person' }, creditMicros(200))
        expect([yield* share(one), yield* share(one, person)]).toEqual([10, 20])
        expect([yield* share(other), yield* share(other, person)]).toEqual([4, 40])

        // the one who looks after them counts the same calls
        const whole = yield* meteredFor('tenant')
        expect(whole.configured).toEqual({
          amount: creditMicros(1_000),
          period: { kind: 'rolling', days: 30 },
        })
        expect(yield* whole.used!(one, new Date(now - 30 * DAY))).toBe(creditMicros(40))
        expect((yield* meteredFor('person')).used).toBeUndefined()

        yield* limits.beginAnew(one, { meter: AI_CREDITS, of: 'tenant' })
        expect([yield* share(one), yield* share(one, person)]).toEqual([0, 20])
        yield* limits.beginAnew(one, { meter: AI_CREDITS, of: 'person' })
        expect(yield* share(one, person)).toBe(0)
        expect(yield* share(other)).toBe(4)
      }),
    ))
})
