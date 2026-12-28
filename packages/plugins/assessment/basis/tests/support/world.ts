// An institution with a round in it, and the people who run it, judge it and
// are in it: everything as the product puts it together.

import { inspect } from 'node:util'
import { Cause, Effect, Exit, Layer } from 'effect'
import { sql } from 'kysely'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { assessmentActions } from '@qualy/plugin-assessment/actions'
import { entities as assessmentEntities } from '@qualy/plugin-assessment/db'
import { permissions as assessmentPermissions } from '@qualy/plugin-assessment/permissions'
import { type BasisChange, fixedScoring } from '@qualy/plugin-assessment/plugin'
import { configurationAccessLayer } from '@qualy/plugin-assessment/server/configuration-access'
import { itemCandidatesLayer } from '@qualy/plugin-assessment/server/item-candidates'
import { Assessment, assessmentTestLayer, schedulePhase } from '@qualy/plugin-assessment/testkit'
import { evidenceDriver } from '@qualy/plugin-assessment-evidence/driver'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { entities as storageEntities } from '@qualy/plugin-storage/db'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import type { Principal } from '@qualy/rbac-contract'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { booted } from '@qualy/rbac-contract/testkit'
import { entities } from '../../src/db/entities.ts'
import { keeper } from '../../src/keeper.ts'
import { reviewPointsLayer } from '../../src/points/service.ts'

const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...storageEntities,
  ...assessmentEntities,
  ...entities,
] as const

/** what was said to have changed, by tenant */
export const changes: BasisChange[] = []

const servicesFor = (url: string) =>
  booted(
    rbacLayer.pipe(
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'rbac', actions: accessActions },
                { owner: 'assessment', actions: assessmentActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(Layer.mergeAll(uiLayer, databaseFor(url, { entities: closure }))),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'assessment', permissions: assessmentPermissions },
      ]),
    },
  )

export const stackFor = (url: string) =>
  reviewPointsLayer.pipe(
    Layer.provideMerge(Layer.merge(configurationAccessLayer, itemCandidatesLayer)),
    Layer.provideMerge(
      assessmentTestLayer({
        itemTypes: [evidenceDriver],
        basis: [keeper],
        basisFollowers: [(change) => Effect.sync(() => void changes.push(change))],
      }),
    ),
    Layer.provideMerge(servicesFor(url)),
  )

export const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, any>,
): Promise<Exit.Exit<A, unknown>> =>
  Effect.runPromiseExit(
    Effect.scoped(effect).pipe(Effect.provide(stackFor(url))) as Effect.Effect<A, unknown>,
  )

export const ok = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 12 })}`)
}

/** what an effect failed with, by its tag; null where it did not */
export const refusalOf = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(effect), (exit): string | null => {
    if (Exit.isSuccess(exit)) return null
    const error = Cause.squash(exit.cause) as { readonly _tag?: string } | null
    return error?._tag ?? inspect(error)
  })

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
const FILING = [
  'assessment.entry.create',
  'assessment.entry.edit',
  'assessment.entry.submit',
  'assessment.review.process',
]

export const world = (slug: string) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const added = (statement: ReturnType<typeof sql>) =>
      Effect.map(runSql(statement), (result) => one<{ id: string }>(result).id)
    const t = yield* added(
      sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`,
    )
    const kind = (name: string) =>
      added(sql`insert into org_types (tenant_id, name) values (${t}, ${name}) returning id`)
    const [company, crew] = [yield* kind('公司'), yield* kind('班组')]
    const base = slug.replaceAll('-', '_')
    const unit = (name: string, path: string, type: string, parent: string | null, depth: number) =>
      added(sql`
        insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
        values (${t}, ${type}, ${parent}, ${name}, ${sql.raw(`'${base}${path}'`)}, ${depth})
        returning id`)
    const root = yield* unit('示例公司', '', company, null, 0)
    const north = yield* unit('北区', '.north', company, root, 1)
    const south = yield* unit('南区', '.south', company, root, 1)
    const team = yield* unit('装配二班', '.north.b2', crew, north, 2)
    const staff = yield* added(sql`
      insert into user_types (tenant_id, code, name, placement_mode)
      values (${t}, 'staff', '员工', 'unrestricted') returning id`)
    const person = (name: string, at: string = team) =>
      added(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${t}, ${name}, ${staff}, ${at}) returning id`)
    const users = {
      admin: yield* person('管理员'),
      reviewer: yield* person('秦川'),
      luo: yield* person('罗禾'),
      stranger: yield* person('温渐', south),
    }
    const principal = (userId: string): Principal => ({ tenantId: t, userId, sessionId: 's' })
    const admin = principal(users.admin)
    const adminRole = yield* added(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
      values (${t}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin') returning id`)
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id) values (${t}, ${users.admin}, ${adminRole})`)
    /** a role with these permissions, held at a unit */
    const holds = (userId: string, code: string, at: string, coverage = 'subtree') =>
      Effect.gen(function* () {
        const role = yield* added(sql`
          insert into roles (tenant_id, code, name, kind, status, anchor_mode)
          values (${t}, ${`r${crypto.randomUUID().slice(0, 8)}`}, ${code}, 'org', 'active', 'allow-list')
          returning id`)
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${t}, ${role}, p.id from permissions p where p.code = ${code}`)
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${t}, ${userId}, ${role}, ${at}, ${coverage})`)
        return role
      })
    const review = yield* holds(users.reviewer, 'assessment.review.process', team, 'self')

    const batch = yield* assessment.createBatch(
      t,
      {
        name: '年度评定',
        materialRange: { start: '2025-01-01', end: '2026-01-01' },
        import: { orgNodeIds: [north], userTypeIds: [staff] },
      },
      admin,
    )
    yield* assessment.replacePlan(
      t,
      batch.id,
      {
        specs: [
          { phaseKey: 'before', displayName: '准备', permissionProfile: [] },
          { phaseKey: 'filing', displayName: '申报', permissionProfile: FILING },
        ],
      },
      admin,
    )
    const { groups } = yield* assessment.replaceScoreGroups(
      t,
      batch.id,
      {
        groups: [{ name: '培训', parentGroupId: null, cap: '100.00', floor: null }],
        expectedVersion: 1,
      },
      admin,
    )
    const step = (id: string) => ({
      stages: [
        {
          id,
          selector: { kind: 'roleAt', nodeTypeId: crew, roleIds: [review] },
          quorum: { type: 'any' },
        },
      ],
    })
    const question = (title: string) =>
      Effect.gen(function* () {
        const { id } = yield* assessment.createItem(
          t,
          batch.id,
          {
            itemType: 'evidence',
            title,
            scoreGroupId: groups[0]!.id,
            maxEntries: null,
            config: {
              entryChannels: ['participant'],
              displayConfig: { basis: '按培训证明上的学时认定。' },
              formConfig: {
                fields: [{ key: 'name', type: 'text', label: '培训名称', required: true }],
              },
              scoringConfig: fixedScoring('1.00'),
              reviewPolicy: { normal: step('first'), escalation: step('second') },
            },
          },
          admin,
        )
        yield* assessment.setItemStatus(t, id, { status: 'active' }, admin)
        return id
      })
    const items = { training: yield* question('参加培训'), contest: yield* question('技能比武') }

    /** the round taking claims, and one of them handed in */
    const filed = Effect.gen(function* () {
      const plan = yield* assessment.getPlan(t, batch.id, admin)
      for (const { id } of plan) {
        yield* schedulePhase(t, batch.id, id, Date.now() + 3_600_000, admin)
        yield* assessment.advancePhase(
          t,
          batch.id,
          { to: id, force: true, reason: 'the suite goes on' },
          admin,
        )
      }
      const { rows } = yield* runSql<{ id: string }>(sql`
        select id from batch_participants where batch_id = ${batch.id} and user_id = ${users.luo}`)
      const as = principal(users.luo)
      const entry = yield* assessment.createEntry(
        t,
        { itemId: items.training, participantId: rows[0]!.id, payload: { name: '叉车操作' } },
        as,
      )
      const sent = yield* assessment.setEntryStatus(t, entry.id, 'in_review', as)
      return sent.currentReviewInstanceId!
    })

    return {
      t,
      users,
      principal,
      admin,
      assessment,
      batchId: batch.id,
      items,
      units: { root, north, south, team },
      holds,
      filed,
      changed: () => changes.filter(({ tenantId }) => tenantId === t),
    }
  })
