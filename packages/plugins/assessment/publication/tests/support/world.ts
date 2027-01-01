// The round these suites publish: two colleges with three classes, people
// with numbers, two of whom share a name and a class, somebody taken off the
// roster, a question people file into, one the office records, one everybody
// is granted, a group that tops out, and a stage people can appeal in.

import { inspect } from 'node:util'
import { Clock, Effect, Exit, Layer, ManagedRuntime } from 'effect'
import { sql } from 'kysely'
import { afterAll } from 'vitest'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { assessmentActions } from '@qualy/plugin-assessment/actions'
import { entities as assessmentEntities } from '@qualy/plugin-assessment/db'
import { permissions as assessmentPermissions } from '@qualy/plugin-assessment/permissions'
import { AssessmentRoundHistory, fixedScoring } from '@qualy/plugin-assessment/plugin'
import { configurationAccessLayer } from '@qualy/plugin-assessment/server/configuration-access'
import {
  Assessment,
  assessmentTestLayer,
  constantDriver,
  roundHistoryLayer,
  schedulePhase,
} from '@qualy/plugin-assessment/testkit'
import { evidenceDriver } from '@qualy/plugin-assessment-evidence/driver'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import type { Orm } from '@qualy/plugin-database/server'
import { databaseFor, releaseBeforeDrop, runSql } from '@qualy/plugin-database/testkit'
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
import { publicationActions } from '../../src/actions.ts'
import { entities } from '../../src/db/entities.ts'
import { permissions } from '../../src/permissions.ts'
import { Publications, publicationsLayer } from '../../src/server/publications.ts'
import { toldLayer } from '../../src/server/told.ts'

export const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...storageEntities,
  ...assessmentEntities,
  ...entities,
] as const

const servicesFor = (url: string, connections?: number) =>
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
                { owner: 'assessment-publication', actions: publicationActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(
        Layer.mergeAll(
          uiLayer,
          databaseFor(url, {
            entities: closure,
            ...(connections === undefined ? {} : { poolSize: connections }),
          }),
        ),
      ),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'assessment', permissions: assessmentPermissions },
        { owner: 'assessment-publication', permissions },
      ]),
    },
  )

export const stackFor = (url: string, connections?: number) =>
  toldLayer.pipe(
    Layer.provideMerge(publicationsLayer),
    Layer.provideMerge(Layer.merge(configurationAccessLayer, roundHistoryLayer)),
    Layer.provideMerge(assessmentTestLayer({ itemTypes: [evidenceDriver, constantDriver] })),
    Layer.provideMerge(servicesFor(url, connections)),
  )

type Services = Layer.Success<ReturnType<typeof stackFor>>

const runtimes = new Map<string, ManagedRuntime.ManagedRuntime<Services, unknown>>()

/** one running stack per database for the whole file, as the application has */
export const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, Services>,
  connections?: number,
) => {
  let runtime = runtimes.get(url)
  if (runtime === undefined) {
    const made = ManagedRuntime.make(stackFor(url, connections))
    runtimes.set(url, made)
    releaseBeforeDrop(url, async () => {
      runtimes.delete(url)
      await made.dispose()
    })
    runtime = made
  }
  return runtime.runPromiseExit(effect)
}

afterAll(async () => {
  for (const runtime of runtimes.values()) await runtime.dispose()
  runtimes.clear()
})

export const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

/** why something was refused: the reason it gives, or else what it is */
export const refused = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), (error) => {
    const { _tag, reason } = error as { _tag?: string; reason?: string }
    return _tag === 'ACCESS_DENIED' ? _tag : (reason ?? _tag ?? String(error))
  })

/** whether the database itself held on to what was published */
export const keptByDatabase = (statement: ReturnType<typeof sql>) =>
  Effect.map(
    Effect.exit(runSql(statement)),
    (exit) =>
      Exit.isFailure(exit) &&
      inspect(exit.cause, { depth: 10 }).includes('chk_assessment_publication_kept'),
  )

/** the same asked at another time of day, by the clock publications open and close by */
export const at = <A, E, R>(when: number, effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Clock.Clock, (clock) =>
    Effect.provideService(effect, Clock.Clock, {
      ...clock,
      currentTimeMillisUnsafe: () => when,
      currentTimeMillis: Effect.succeed(when),
      currentTimeNanosUnsafe: () => BigInt(when) * 1_000_000n,
      currentTimeNanos: Effect.succeed(BigInt(when) * 1_000_000n),
      sleep: (duration) => clock.sleep(duration),
    }),
  )

const FILLING = [
  'assessment.entry.create',
  'assessment.entry.edit',
  'assessment.entry.submit',
  'assessment.entry.withdraw',
  'assessment.entry.abandon',
  'assessment.entry.record',
  'assessment.review.process',
]
const APPEALS = ['assessment.entry.appeal', 'assessment.review.process']

export const HOUR = 3_600_000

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
    const school = yield* kind('School')
    const college = yield* kind('College')
    const clazz = yield* kind('Class')
    const base = slug.replaceAll('-', '_')
    const node = (name: string, type: string, path: string, depth: number, parent: string | null) =>
      added(sql`
        insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
        values (${t}, ${type}, ${parent}, ${name}, ${sql.raw(`'${path}'`)}, ${depth}) returning id`)
    const root = yield* node('Root', school, base, 0, null)
    const collegeA = yield* node('College A', college, `${base}.a`, 1, root)
    const collegeB = yield* node('College B', college, `${base}.b`, 1, root)
    const classA1 = yield* node('Class A1', clazz, `${base}.a.a1`, 2, collegeA)
    const classA2 = yield* node('Class A2', clazz, `${base}.a.a2`, 2, collegeA)
    const classB1 = yield* node('Class B1', clazz, `${base}.b.b1`, 2, collegeB)

    const type = (code: string) =>
      added(sql`
        insert into user_types (tenant_id, code, name, placement_mode)
        values (${t}, ${code}, ${code}, 'unrestricted') returning id`)
    const student = yield* type('student')
    const staff = yield* type('staff')
    const person = (name: string, where: string, as: string, businessNo: string | null = null) =>
      added(sql`
        insert into users (tenant_id, display_name, business_no, user_type_id, primary_org_node_id)
        values (${t}, ${name}, ${businessNo}, ${as}, ${where}) returning id`)
    const users = {
      admin: yield* person('Admin', root, staff),
      /** administers rounds and may not publish them */
      keeper: yield* person('Keeper', root, staff),
      /** may do both, over the first college only */
      dean: yield* person('Dean', collegeA, staff),
      office: yield* person('Office', root, staff),
      zhang: yield* person('张三', classA1, student, '20260001'),
      namesake: yield* person('张三', classA1, student, '20260002'),
      li: yield* person('李四', classA1, student, '20260003'),
      wang: yield* person('王五', classA2, student, '20260004'),
      zhao: yield* person('赵六', classB1, student, '20260005'),
      gone: yield* person('钱七', classB1, student, '20260006'),
    }
    const principal = (userId: string): Principal => ({ tenantId: t, userId, sessionId: 's' })
    const admin = principal(users.admin)

    const adminRole = yield* added(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
      values (${t}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin') returning id`)
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id) values (${t}, ${users.admin}, ${adminRole})`)
    const role = (code: string, permitted: readonly string[]) =>
      Effect.gen(function* () {
        const id = yield* added(sql`
          insert into roles (tenant_id, code, name, kind, status, anchor_mode)
          values (${t}, ${code}, ${code}, 'org', 'active', 'allow-list') returning id`)
        for (const permission of permitted) {
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${t}, ${id}, p.id from permissions p where p.code = ${permission}`)
        }
        return id
      })
    const grant = (userId: string, roleId: string, where: string, coverage: 'self' | 'subtree') =>
      runSql(sql`
        insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
        values (${t}, ${userId}, ${roleId}, ${where}, ${coverage})`)
    const reviewer = yield* role('reviewer', ['assessment.review.process'])
    for (const where of [classA1, classA2, classB1]) {
      yield* grant(users.office, reviewer, where, 'self')
    }
    const recorder = yield* role('recorder', ['assessment.entry.record'])
    yield* grant(users.office, recorder, root, 'subtree')
    const manage = yield* role('manager', ['assessment.batch.manage'])
    yield* grant(users.keeper, manage, root, 'subtree')
    yield* grant(users.dean, manage, collegeA, 'subtree')
    const publish = yield* role('publisher', ['assessment.publication.manage'])
    yield* grant(users.dean, publish, collegeA, 'subtree')

    const batch = yield* assessment.createBatch(
      t,
      {
        name: 'Round',
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        import: { orgNodeIds: [root], userTypeIds: [student] },
      },
      admin,
    )
    const stage = (phaseKey: string, permissionProfile: readonly string[]) => ({
      phaseKey,
      displayName: phaseKey,
      permissionProfile: [...permissionProfile],
    })
    yield* assessment.replacePlan(
      t,
      batch.id,
      { specs: [stage('filling', FILLING), stage('show', APPEALS), stage('close', [])] },
      admin,
    )
    const sheet = yield* assessment.replaceScoreGroups(
      t,
      batch.id,
      {
        groups: [{ name: 'Sheet', parentGroupId: null, cap: '100.00', floor: null }],
        expectedVersion: 1,
      },
      admin,
    )
    const { groups, version: groupsVersion } = yield* assessment.replaceScoreGroups(
      t,
      batch.id,
      {
        groups: [
          { ...sheet.groups[0]! },
          { name: 'Conduct', parentGroupId: sheet.groups[0]!.id, cap: '5.00', floor: null },
          { name: 'Sports', parentGroupId: sheet.groups[0]!.id, cap: '10.00', floor: null },
        ],
        expectedVersion: sheet.version,
      },
      admin,
    )
    const group = (name: string) => groups.find((one) => one.name === name)!.id
    const steps = (id: string) => ({
      stages: [
        {
          id,
          selector: { kind: 'roleAt', nodeTypeId: clazz, roleIds: [reviewer] },
          quorum: { type: 'any' },
        },
      ],
    })
    const ask = (
      title: string,
      itemType: 'evidence' | 'constant',
      where: string,
      amount: string,
      channel: 'participant' | 'administrative' | null,
    ) =>
      Effect.gen(function* () {
        const item = yield* assessment.createItem(
          t,
          batch.id,
          {
            itemType,
            title,
            // one of those above by its name, or one made since by its id
            scoreGroupId: groups.find(({ name }) => name === where)?.id ?? where,
            maxEntries: null,
            config: {
              entryChannels: channel === null ? [] : [channel],
              formConfig: itemType === 'constant' ? {} : { fields: [] },
              scoringConfig: fixedScoring(amount),
              reviewPolicy:
                itemType === 'constant'
                  ? { mode: 'none' }
                  : { normal: steps('first'), escalation: steps('second') },
            },
          },
          admin,
        )
        yield* assessment.setItemStatus(t, item.id, { status: 'active' }, admin)
        return item.id
      })
    const items = {
      service: yield* ask('Service', 'evidence', 'Conduct', '3.00', 'participant'),
      granted: yield* ask('Granted', 'constant', 'Conduct', '1.00', null),
      offence: yield* ask('Offence', 'evidence', 'Conduct', '-1.50', 'administrative'),
      race: yield* ask('Race', 'evidence', 'Sports', '2.00', 'participant'),
    }
    const plan = yield* assessment.getPlan(t, batch.id, admin)
    const [filling, show, close] = plan.map(({ id }) => id) as [string, string, string]
    /** the times the last two stages begin, both ahead */
    const showAt = Math.ceil(Date.now() / 1000) * 1000 + HOUR
    const closeAt = showAt + 24 * HOUR
    yield* schedulePhase(t, batch.id, filling, Date.now() + HOUR / 2, admin)
    yield* assessment.advancePhase(
      t,
      batch.id,
      { to: filling, force: true, reason: 'the suite begins' },
      admin,
    )
    const schedule = (stageId: string, when: number | null) =>
      schedulePhase(t, batch.id, stageId, when, admin)

    const { rows } = yield* runSql<{ id: string; user_id: string }>(
      sql`select id, user_id from batch_participants where batch_id = ${batch.id}`,
    )
    const participant = (who: keyof typeof users) =>
      rows.find((row) => row.user_id === users[who])!.id

    const file = (who: keyof typeof users, itemId: string) =>
      Effect.gen(function* () {
        const as = principal(users[who])
        const entry = yield* assessment.createEntry(
          t,
          { itemId, participantId: participant(who), payload: {} },
          as,
        )
        return yield* assessment.setEntryStatus(t, entry.id, 'in_review', as)
      })
    const judge = (
      entry: { readonly currentReviewInstanceId: string | null },
      decision: { decision: 'approve' } | { decision: 'reject'; comment: string },
    ) =>
      Effect.gen(function* () {
        const { rows: at } = yield* runSql<{ route: 'normal' | 'escalation'; stage: string }>(sql`
          select current_route as route, current_stage_id as stage from review_instances
          where id = ${entry.currentReviewInstanceId}`)
        yield* assessment.decideReview(
          t,
          entry.currentReviewInstanceId!,
          {
            ...(decision.decision === 'approve'
              ? { decision: 'approve' as const, recognition: { values: {} } }
              : { reasonId: 'other', ...decision }),
            expectedStage: { route: at[0]!.route, stageId: at[0]!.stage },
          },
          principal(users.office),
        )
      })
    const approved = (who: keyof typeof users, itemId: string) =>
      Effect.gen(function* () {
        const entry = yield* file(who, itemId)
        yield* judge(entry, { decision: 'approve' })
        return entry.id
      })
    const recorded = (who: keyof typeof users, itemId: string) =>
      Effect.map(
        assessment.createEntry(
          t,
          { itemId, participantId: participant(who), payload: {}, note: 'on record' },
          principal(users.office),
        ),
        ({ id }) => id,
      )

    // 7.00: six points of service and the one granted top out at five, and a race
    yield* approved('zhang', items.service)
    const zhangService = yield* approved('zhang', items.service)
    yield* approved('zhang', items.race)
    // 3.00 for two of them
    yield* approved('namesake', items.race)
    yield* approved('li', items.race)
    // 1.00, with one refused and one nobody has decided
    yield* judge(yield* file('wang', items.service), { decision: 'reject', comment: 'not this' })
    const waiting = yield* file('wang', items.race)
    // -0.50
    yield* recorded('zhao', items.offence)
    yield* assessment.removeParticipants(
      t,
      batch.id,
      { whom: { participantIds: [participant('gone')] }, reason: 'left' },
      admin,
    )

    return {
      t,
      users,
      principal,
      admin,
      batchId: batch.id,
      units: { root, collegeA, collegeB, classA1, classA2, classB1 },
      types: { school, college, clazz },
      items,
      groups: { sheet: group('Sheet'), conduct: group('Conduct'), sports: group('Sports') },
      groupsNow: groups,
      groupsVersion,
      stages: { filling, show, close },
      showAt,
      closeAt,
      schedule,
      participant,
      ask,
      file,
      judge,
      approved,
      recorded,
      entries: { zhangService, waiting },
      assessment,
      publications: yield* Publications,
      history: yield* AssessmentRoundHistory,
    }
  })

export type World = Effect.Success<ReturnType<typeof world>>

/** a copy of the round as it is now, as a draft */
export const drafted = (
  w: World,
  name = 'First',
  asOf: number | null = null,
  like: string | null = null,
) => w.publications.making.make(w.t, w.batchId, { name, asOf, like }, w.admin)

/** a publication as it is held, read by whoever publishes */
export const detailOf = (w: World, id: string) => w.publications.reading.detail(w.t, id, w.admin)

/** a publication as one of its people has it, read by whoever publishes */
export const asSomebody = (w: World, id: string, who: keyof World['users']) =>
  w.publications.showing.read(
    w.t,
    id,
    { kind: 'as', participantId: w.participant(who), audience: null },
    w.admin,
  )

export const confirmed = (w: World, id: string) =>
  Effect.gen(function* () {
    const { publication } = yield* detailOf(w, id)
    yield* w.publications.making.confirm(
      w.t,
      id,
      { contentHash: publication.contentHash, revision: publication.revision },
      w.admin,
    )
  })

/** decides about a publication as it stands */
export const decided = (
  w: World,
  id: string,
  change: Parameters<World['publications']['deciding']['change']>[3],
) =>
  Effect.gen(function* () {
    const { publication } = yield* detailOf(w, id)
    yield* w.publications.deciding.change(w.t, id, publication.revision, change, w.admin)
  })

export type { Orm }
