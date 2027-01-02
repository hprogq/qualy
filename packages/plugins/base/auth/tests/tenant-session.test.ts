import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Deferred, Effect, Exit, Fiber } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createTestContext,
  postgresAvailable,
  runSql,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import { transaction, type Orm } from '@qualy/plugin-database/server'

// Turning a tenant off ends its sessions, and lets no new one in.
//
// Both halves are triggers (db/baseline/0001_tenant_session_lifecycle.sql),
// because the rule holds for whoever writes: a tenant can be turned off by
// hand in a database client, and a sign-in that read the tenant as enabled a
// moment earlier still has its session to insert.

let db: TestContext

const run = <A, E>(effect: Effect.Effect<A, E, Orm>) =>
  Effect.runPromise(Effect.provide(effect, db.services))

const one = <Row>(statement: ReturnType<typeof sql<Row>>) =>
  Effect.map(runSql(statement), ({ rows }) => rows[0]!)

/** a tenant that is on, with somebody who can be signed in */
const tenantWithPerson = Effect.fn('tenantWithPerson')(function* (slug: string) {
  const tenant = (yield* one(
    sql<{ id: string }>`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`,
  )).id
  const orgType = (yield* one(
    sql<{ id: string }>`
      insert into org_types (tenant_id, name) values (${tenant}, 'Unit') returning id`,
  )).id
  const unit = (yield* one(
    sql<{ id: string }>`
      insert into org_nodes (tenant_id, org_type_id, name, path, depth)
      values (${tenant}, ${orgType}, 'Root', ${slug}::ltree, 0) returning id`,
  )).id
  const userType = (yield* one(
    sql<{ id: string }>`
      insert into user_types (tenant_id, code, name, placement_mode)
      values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id`,
  )).id
  const user = (yield* one(
    sql<{ id: string }>`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
      values (${tenant}, 'Ada', ${userType}, ${unit}) returning id`,
  )).id
  const door = (yield* one(
    sql<{ id: string }>`
      insert into auth_providers (tenant_id, code, type, name)
      values (${tenant}, 'local', 'local', 'Local') returning id`,
  )).id
  return {
    signIn: (token: string) =>
      runSql(sql`
        insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
        values (${tenant}, ${user}, ${door}, ${token}, now() + interval '1 day')`),
    turn: (enabled: boolean) =>
      runSql(sql`update tenants set enabled = ${enabled} where id = ${tenant}`),
    /** what a sign-in holds on the tenant while it goes on */
    hold: runSql(sql`select id from tenants where id = ${tenant} for key share`),
    sessions: Effect.map(
      one(sql<{ n: number }>`
        select count(*)::int as n from sessions where tenant_id = ${tenant}`),
      ({ n }) => n,
    ),
  }
})

/** true once another connection waits for what this transaction holds */
const waitedFor = Effect.gen(function* () {
  for (let tries = 0; tries < 200; tries += 1) {
    yield* runSql(sql`select pg_stat_clear_snapshot()`)
    const { n } = yield* one(sql<{ n: number }>`
      select count(*)::int as n from pg_stat_activity
       where datname = current_database() and pg_backend_pid() = any(pg_blocking_pids(pid))`)
    if (n > 0) return true
    yield* Effect.sleep('20 millis')
  }
  return false
})

beforeAll(async () => {
  if (!postgresAvailable) return
  db = await createTestContext('tenant-session')
})
afterAll(async () => {
  await db?.dispose()
})

describe.runIf(postgresAvailable)('turning a tenant off', () => {
  it('ends its sessions, and turning it on again brings none back', async () => {
    const counted = await run(
      Effect.gen(function* () {
        const tenant = yield* tenantWithPerson('ends')
        yield* tenant.signIn('ends-1')
        const undone = yield* Effect.flip(
          transaction(
            Effect.gen(function* () {
              yield* tenant.turn(false)
              const inside = yield* tenant.sessions
              return yield* Effect.fail({ inside })
            }),
          ),
        )
        const kept = yield* tenant.sessions
        yield* tenant.turn(false)
        yield* tenant.turn(true)
        return { undone, kept, left: yield* tenant.sessions }
      }),
    )
    expect(counted.undone).toEqual({ inside: 0 })
    expect(counted.kept, 'a change that was undone ended a session').toBe(1)
    expect(counted.left).toBe(0)
  })

  it('refuses the session of a sign-in that had already read it as on', async () => {
    const raced = await run(
      Effect.gen(function* () {
        const tenant = yield* tenantWithPerson('refuses')
        const reading = yield* Deferred.make<void>()
        const off = yield* Deferred.make<void>()
        const signingIn = yield* Effect.forkChild(
          Effect.exit(
            transaction(
              Effect.gen(function* () {
                yield* tenant.hold
                yield* Deferred.succeed(reading, undefined)
                yield* Deferred.await(off)
                yield* tenant.signIn('refuses-1')
              }),
            ),
          ),
        )
        yield* Deferred.await(reading)
        const waited = yield* transaction(
          Effect.gen(function* () {
            yield* tenant.turn(false)
            yield* Deferred.succeed(off, undefined)
            return yield* waitedFor
          }),
        )
        const signedIn = yield* Fiber.join(signingIn)
        return { waited, signedIn, left: yield* tenant.sessions }
      }),
    )
    expect(raced.waited, 'the sign-in did not wait for the change').toBe(true)
    expect(Exit.isFailure(raced.signedIn)).toBe(true)
    expect(inspect(raced.signedIn, { depth: 8 })).toContain('chk_session_tenant_enabled')
    expect(raced.left).toBe(0)
  })

  it('ends the session of a sign-in that finished first', async () => {
    const raced = await run(
      Effect.gen(function* () {
        const tenant = yield* tenantWithPerson('finished')
        const signedIn = yield* Deferred.make<void>()
        const signingIn = yield* Effect.forkChild(
          transaction(
            Effect.gen(function* () {
              yield* tenant.hold
              yield* tenant.signIn('finished-1')
              yield* Deferred.succeed(signedIn, undefined)
              return yield* waitedFor
            }),
          ),
        )
        yield* Deferred.await(signedIn)
        yield* tenant.turn(false)
        const waited = yield* Fiber.join(signingIn)
        return { waited, left: yield* tenant.sessions }
      }),
    )
    expect(raced.waited, 'the change did not wait for the sign-in').toBe(true)
    expect(raced.left).toBe(0)
  })
})
