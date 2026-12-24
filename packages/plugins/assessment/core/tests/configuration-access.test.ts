import { inspect } from 'node:util'
import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { Deferred, Effect, Exit, Layer } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { transaction, type Orm } from '@qualy/plugin-database/server'
import { AssessmentConfigurationAccess } from '../src/plugin.ts'
import { configurationAccessLayer } from '../src/server/configuration-access.ts'
import { ok, one, servicesFor } from './support/round.ts'

// The narrow face other plugins get about a round's administration, held to
// its two promises apart: requireManage is the ACTOR gate - the same
// frozen-anchors predicate the batch list projects - and boundary is a FACT
// about the round, no actor involved. An unknown batch answers BatchNotFound
// from both; a real batch with no anchors answers an empty boundary, which
// is a different statement and must never collapse into not-found. And
// holdManaged is the actor gate of a write: nobody changes its answer, nor
// the round, before the writer is done.

const run = <A, E>(url: string, effect: Effect.Effect<A, E, AssessmentConfigurationAccess | Orm>) =>
  Effect.runPromiseExit(
    Effect.provide(effect, configurationAccessLayer.pipe(Layer.provideMerge(servicesFor(url)))),
  )

/** two colleges, an administrator anchored at each, and a tenant admin */
const seed = (slug: string) =>
  Effect.gen(function* () {
    const tenant = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
    ).id
    const type = (code: string) =>
      Effect.map(
        runSql(
          sql`insert into org_types (tenant_id, name) values (${tenant}, ${code}) returning id`,
        ),
        (result) => one<{ id: string }>(result).id,
      )
    const schoolType = yield* type('school')
    const collegeType = yield* type('college')
    const node = (
      typeId: string,
      parent: string | null,
      name: string,
      path: string,
      depth: number,
    ) =>
      Effect.map(
        runSql(sql`
          insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
          values (${tenant}, ${typeId}, ${parent}, ${name}, ${path}, ${depth}) returning id`),
        (result) => one<{ id: string }>(result).id,
      )
    const root = yield* node(schoolType, null, 'School', 'r', 0)
    const collegeA = yield* node(collegeType, root, 'College A', 'r.a', 1)
    const collegeB = yield* node(collegeType, root, 'College B', 'r.b', 1)
    const staffType = one<{ id: string }>(
      yield* runSql(sql`
        insert into user_types (tenant_id, code, name, placement_mode)
        values (${tenant}, 'staff', 'staff', 'unrestricted') returning id`),
    ).id
    const person = (name: string, nodeId: string) =>
      Effect.map(
        runSql(sql`
          insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
          values (${tenant}, ${name}, ${staffType}, ${nodeId}) returning id`),
        (result) => one<{ id: string }>(result).id,
      )
    const owner = yield* person('Owner', root)
    const ownerRole = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
        values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
        returning id`),
    ).id
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${owner}, ${ownerRole})`)
    const collegeAdmin = Effect.fn('collegeAdmin')(function* (code: string, nodeId: string) {
      const user = yield* person(code, nodeId)
      const role = one<{ id: string }>(
        yield* runSql(sql`
          insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
          values (${tenant}, ${code}, ${code}, 'org', 'active', 'explicit', 'allow-list')
          returning id`),
      ).id
      const permission = one<{ id: string }>(
        yield* runSql(sql`select id from permissions where code = 'assessment.batch.manage'`),
      ).id
      yield* runSql(sql`
        insert into role_permissions (tenant_id, role_id, permission_id)
        values (${tenant}, ${role}, ${permission})`)
      yield* runSql(sql`
        insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
        values (${tenant}, ${user}, ${role}, ${nodeId}, 'subtree')`)
      return { tenantId: tenant, userId: user, sessionId: 's' } satisfies Principal
    })
    const adminA = yield* collegeAdmin('admin-a', collegeA)
    const adminB = yield* collegeAdmin('admin-b', collegeB)
    const batch = (name: string, anchors: readonly string[]) =>
      Effect.gen(function* () {
        const id = one<{ id: string }>(
          yield* runSql(sql`
            insert into assessment_batches (tenant_id, name, material_range)
            values (${tenant}, ${name}, daterange('2026-03-01', '2026-09-01')) returning id`),
        ).id
        for (const anchor of anchors) {
          yield* runSql(sql`
            insert into batch_management_anchors (tenant_id, batch_id, org_node_id)
            values (${tenant}, ${id}, ${anchor})`)
        }
        return id
      })
    const batchA = yield* batch('Round A', [collegeA])
    const anchorless = yield* batch('Leftover', [])
    return {
      tenant,
      collegeA,
      batchA,
      anchorless,
      admin: { tenantId: tenant, userId: owner, sessionId: 's' } satisfies Principal,
      adminA,
      adminB,
    }
  })

describe.runIf(postgresAvailable)('the configuration access face', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-configuration-access')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('gates the actor by the same predicate the batch list projects', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('cfg-access')
          const access = yield* AssessmentConfigurationAccess
          yield* access.requireManage(f.tenant, f.batchA, f.admin)
          yield* access.requireManage(f.tenant, f.batchA, f.adminA)
          const outside = yield* Effect.exit(access.requireManage(f.tenant, f.batchA, f.adminB))
          // another power over the same round, held beside this one or not
          const also = ['assessment.entry.record']
          yield* access.requireManage(f.tenant, f.batchA, f.admin, also)
          const without = yield* Effect.exit(
            access.requireManage(f.tenant, f.batchA, f.adminA, also),
          )
          return { outside, without }
        }),
      ),
    )
    for (const refused of [outcome.outside, outcome.without]) {
      expect(Exit.isFailure(refused)).toBe(true)
      expect(inspect(refused, { depth: 6 })).toContain('ACCESS_DENIED')
    }
  })

  it('answers an unknown batch as not-found from both faces, tenant-wide included', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('cfg-unknown')
          const access = yield* AssessmentConfigurationAccess
          const ghost = randomUUID()
          const manage = yield* Effect.exit(access.requireManage(f.tenant, ghost, f.admin))
          const fact = yield* Effect.exit(access.boundary(f.tenant, ghost))
          return { manage, fact }
        }),
      ),
    )
    expect(Exit.isFailure(outcome.manage)).toBe(true)
    expect(inspect(outcome.manage, { depth: 6 })).toContain('ASSESSMENT_BATCH_NOT_FOUND')
    expect(Exit.isFailure(outcome.fact)).toBe(true)
    expect(inspect(outcome.fact, { depth: 6 })).toContain('ASSESSMENT_BATCH_NOT_FOUND')
  })

  it('holds the round and the tenant for whoever goes on to write, until they are done', async () => {
    const { free, outside, ghost } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('cfg-hold')
          const access = yield* AssessmentConfigurationAccess
          const holding = yield* Deferred.make<void>()
          const seen = yield* Deferred.make<void>()
          const writer = transaction(
            Effect.gen(function* () {
              yield* access.holdManaged(f.tenant, f.batchA, f.adminA)
              yield* Deferred.succeed(holding, undefined)
              yield* Deferred.await(seen)
            }),
          )
          // what an insert that refers to either would ask for
          const free = (table: string, id: string) =>
            Effect.map(
              Effect.exit(
                runSql(
                  sql`select 1 from ${sql.table(table)} where id = ${id} for key share nowait`,
                ),
              ),
              Exit.isSuccess,
            )
          const both = Effect.all([free('assessment_batches', f.batchA), free('tenants', f.tenant)])
          const [during] = yield* Effect.all(
            [
              Deferred.await(holding).pipe(
                Effect.andThen(both),
                Effect.ensuring(Deferred.succeed(seen, undefined)),
              ),
              writer,
            ],
            { concurrency: 'unbounded' },
          )
          const asked = (batchId: string, as: Principal) =>
            Effect.exit(transaction(access.holdManaged(f.tenant, batchId, as)))
          return {
            free: [during, yield* both],
            outside: yield* asked(f.batchA, f.adminB),
            ghost: yield* asked(randomUUID(), f.admin),
          }
        }),
      ),
    )
    expect(free).toEqual([
      [false, false],
      [true, true],
    ])
    expect(inspect(outside, { depth: 6 })).toContain('ACCESS_DENIED')
    expect(inspect(ghost, { depth: 6 })).toContain('ASSESSMENT_BATCH_NOT_FOUND')
  })

  it('asks what they may do only once it is held, so nobody writes on an authority just taken back', async () => {
    const late = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('cfg-late')
          const access = yield* AssessmentConfigurationAccess
          const revoking = yield* Deferred.make<void>()
          const [, late] = yield* Effect.all(
            [
              transaction(
                Effect.gen(function* () {
                  yield* runSql(sql`select 1 from tenants where id = ${f.tenant} for update`)
                  yield* Deferred.succeed(revoking, undefined)
                  // long enough for the other to have come and be waiting
                  yield* Effect.sleep(100)
                  yield* runSql(sql`
                    update role_grants set revoked_at = now() where user_id = ${f.adminA.userId}`)
                }),
              ),
              Deferred.await(revoking).pipe(
                Effect.andThen(
                  Effect.exit(transaction(access.holdManaged(f.tenant, f.batchA, f.adminA))),
                ),
              ),
            ],
            { concurrency: 'unbounded' },
          )
          return late
        }),
      ),
    )
    expect(inspect(late, { depth: 6 })).toContain('ACCESS_DENIED')
  })

  it('states the boundary as a fact: frozen anchors, or an empty set that is not not-found', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('cfg-boundary')
          const access = yield* AssessmentConfigurationAccess
          const anchored = yield* access.boundary(f.tenant, f.batchA)
          const empty = yield* access.boundary(f.tenant, f.anchorless)
          return { anchored, empty, collegeA: f.collegeA }
        }),
      ),
    )
    expect(outcome.anchored.managementAnchors).toEqual([outcome.collegeA])
    expect(outcome.empty.managementAnchors).toEqual([])
  })
})
