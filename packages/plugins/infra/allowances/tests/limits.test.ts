import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allowanceOf, OwnLimits, type Allowance } from '@qualy/allowance-contract'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import { transaction } from '@qualy/plugin-database/server'
import { entities } from '../src/db/entities.ts'
import { serviceLayer } from '../src/server/index.ts'

// What one institution was given is asked for like what everybody has, and is
// nobody else's.

const points: Allowance = { amount: 100n, period: { kind: 'rolling', days: 30 } }
const room: Allowance = { amount: 5n, period: null }

describe.skipIf(!postgresAvailable)('limits of an institution of its own', () => {
  let context: TestContext
  beforeAll(async () => {
    context = await createTestContext('allowances')
  })
  afterAll(async () => {
    await context?.dispose()
  })

  const run = <A, E>(effect: Effect.Effect<A, E, any>): Promise<A> =>
    Effect.runPromise(
      Effect.provide(
        effect,
        serviceLayer.pipe(
          Layer.provideMerge(databaseFor(context.url, { entities: [...entities] })),
        ),
      ) as Effect.Effect<A, E>,
    )
  const institution = (slug: string) =>
    Effect.map(
      runSql<{ id: string }>(
        sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`,
      ),
      ({ rows }) => rows[0]!.id,
    )
  const kept = (tenantId: string) =>
    Effect.map(
      runSql(sql`select 1 from tenant_allowances where tenant_id = ${tenantId}`),
      ({ rows }) => rows.length,
    )

  it('hold for it alone, as a whole and for each person apart, until they are taken back', () =>
    run(
      Effect.gen(function* () {
        const limits = yield* OwnLimits
        const one = yield* institution('one')
        const other = yield* institution('other')
        const whole = (tenantId: string) => allowanceOf('points', { tenantId }, points)
        const person = allowanceOf('points', { tenantId: one, userId: 'u' }, points)

        yield* limits.give(one, { meter: 'points', of: 'tenant' }, 250n)
        expect(yield* whole(one)).toEqual({ ...points, amount: 250n })
        expect(yield* whole(other)).toEqual(points)
        expect(yield* person).toEqual(points)
        // none at all is a limit like any other
        yield* limits.give(one, { meter: 'points', of: 'person' }, 0n)
        expect(yield* person).toEqual({ ...points, amount: 0n })
        expect(yield* allowanceOf('room', { tenantId: one }, room)).toEqual(room)
        expect(yield* limits.list(one)).toEqual([
          { meter: 'points', of: 'tenant', amount: 250n, from: null },
          { meter: 'points', of: 'person', amount: 0n, from: null },
        ])

        yield* limits.give(one, { meter: 'points', of: 'tenant' }, null)
        yield* limits.give(one, { meter: 'points', of: 'person' }, null)
        expect(yield* whole(one)).toEqual(points)
        // and nothing is left that says nothing
        expect(yield* kept(one)).toBe(0)
      }),
    ))

  it('count anew from when they are told to, whatever the amount is', () =>
    run(
      Effect.gen(function* () {
        const limits = yield* OwnLimits
        const tenantId = yield* institution('anew')
        const meter = { meter: 'points', of: 'tenant' } as const
        const now = () => allowanceOf('points', { tenantId }, points)
        yield* limits.give(tenantId, meter, 250n)
        yield* limits.beginAnew(tenantId, meter)
        const begun = yield* now()
        expect(begun).toEqual({
          amount: 250n,
          period: { kind: 'rolling', days: 30, from: expect.any(Number) },
        })
        // back to what everybody has, and still not what was used before
        yield* limits.give(tenantId, meter, null)
        expect(yield* now()).toEqual({ amount: 100n, period: begun.period })
        // what is held rather than used up has nothing to begin anew
        yield* limits.beginAnew(tenantId, { meter: 'room', of: 'tenant' })
        expect(yield* allowanceOf('room', { tenantId }, room)).toEqual(room)
      }),
    ))

  it('are part of whatever is done to an institution, and go with it', () =>
    run(
      Effect.gen(function* () {
        const limits = yield* OwnLimits
        const tenantId = yield* institution('gone')
        const given = limits.give(tenantId, { meter: 'points', of: 'tenant' }, 1n)
        yield* Effect.exit(transaction(Effect.andThen(given, Effect.fail('thought better of it'))))
        expect(yield* kept(tenantId)).toBe(0)
        yield* given
        yield* runSql(sql`delete from tenants where id = ${tenantId}`)
        expect(yield* kept(tenantId)).toBe(0)
      }),
    ))
})
