import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Access } from '../src/server/index.ts'
import { ok, run, seed } from './support/rbac.ts'

// One role given to a number of people at once: what the consumer is told
// beforehand has to be what the write then does, pair by pair. And what a
// role carries is agreed to by others, so when it stops carrying something
// has to stay known.

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
const all = <T>(result: unknown) => (result as { rows: T[] }).rows

/** two kinds of unit, people of two kinds, and somebody who may give some of the roles there are */
const seedGiving = Effect.fn('seedGiving')(function* () {
  const f = yield* seed()
  const id = (statement: Parameters<typeof runSql>[0]) =>
    Effect.map(runSql(statement), (result) => one<{ id: string }>(result).id)
  const unitType = one<{ id: string }>(
    yield* runSql(sql`select org_type_id as id from org_nodes where id = ${f.root}`),
  ).id
  const classType = yield* id(
    sql`insert into org_types (tenant_id, name) values (${f.tenant}, 'Class') returning id`,
  )
  const labType = yield* id(
    sql`insert into org_types (tenant_id, name) values (${f.tenant}, 'Lab') returning id`,
  )
  const unit = (name: string, path: string, type: string, parent: string) =>
    id(sql`
      insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
      values (${f.tenant}, ${parent}, ${type}, ${name}, ${path}::ltree, ${path.split('.').length - 1})
      returning id`)
  const klass = yield* unit('Class A', 'r.c.a', classType, f.child)
  const other = yield* unit('Other', 'r.o', unitType, f.root)
  const beyond = yield* unit('Class B', 'r.o.b', classType, other)
  const student = yield* id(sql`
    insert into user_types (tenant_id, code, name, placement_mode)
    values (${f.tenant}, 'student', 'Student', 'unrestricted') returning id`)
  const person = (name: string, type: string, enabled = true) =>
    id(sql`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, enabled)
      values (${f.tenant}, ${name}, ${type}, ${f.root}, ${enabled}) returning id`)
  const manage = yield* id(sql`select id from permissions where code = 'iam.grant.manage'`)
  const tree = yield* id(sql`select id from permissions where code = 'org.tree.manage'`)
  const role = (
    code: string,
    with_: {
      readonly carries?: readonly string[]
      readonly at?: string
      readonly held?: 'draft' | 'active'
      readonly assignable?: boolean
    } = {},
  ) =>
    Effect.gen(function* () {
      const created = yield* id(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, eligibility_mode,
                           anchor_mode, assignable)
        values (${f.tenant}, ${code}, ${code}, 'org', ${with_.held ?? 'active'}, 'explicit',
                'allow-list', ${with_.at === undefined ? 'unrestricted' : 'allow-list'},
                ${with_.assignable ?? true})
        returning id`)
      yield* runSql(sql`
        insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
        values (${f.tenant}, ${created}, ${f.userType})`)
      if (with_.at !== undefined) {
        yield* runSql(sql`
          insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
          values (${f.tenant}, ${created}, ${with_.at})`)
      }
      for (const permission of with_.carries ?? [tree]) {
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          values (${f.tenant}, ${created}, ${permission})`)
      }
      return created
    })
  const giver = yield* role('giver', { carries: [manage] })
  const anywhere = yield* role('anywhere')
  const classOnly = yield* role('class-only', { at: classType })
  const labOnly = yield* role('lab-only', { at: labType })
  const theirs = yield* role('theirs')
  yield* role('closed', { assignable: false })
  yield* role('draft', { held: 'draft' })
  yield* runSql(sql`
    insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
    values (${f.tenant}, ${giver}, ${anywhere}), (${f.tenant}, ${giver}, ${classOnly}),
           (${f.tenant}, ${giver}, ${labOnly})`)
  const dean = yield* person('Dean', f.userType)
  yield* runSql(sql`
    insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
    values (${f.tenant}, ${dean}, ${giver}, ${f.child}, 'subtree')`)
  return {
    ...f,
    unitType,
    classType,
    labType,
    klass,
    beyond,
    roles: { anywhere, classOnly, labOnly, theirs },
    dean,
    actor: { tenantId: f.tenant, userId: dean, sessionId: 'dean' },
    li: yield* person('Li', f.userType),
    away: yield* person('Away', f.userType, false),
    pupil: yield* person('Pupil', student),
  }
})

describe.runIf(postgresAvailable)('a role given to many at once', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  let f: Effect.Success<ReturnType<typeof seedGiving>>
  beforeAll(async () => {
    db = await createTestContext('rbac-giving-many')
    f = ok(await run(db.url, seedGiving()))
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('names the roles, where each can be held, and why one is not to be had', async () => {
    const { near, far } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const rbac = yield* Rbac
          const ask = (orgNodeIds: readonly string[]) =>
            rbac.listRolesToGive({ tenantId: f.tenant, actor: f.actor, orgNodeIds })
          return { near: yield* ask([f.child, f.klass]), far: yield* ask([f.beyond]) }
        }),
      ),
    )
    const said = (roles: typeof near) =>
      Object.fromEntries(roles.map((role) => [role.name, role.refusal]))
    // one closed to new grants, and one that is not in force, are not roles to give
    expect(said(near)).toEqual({
      giver: 'authority',
      anywhere: null,
      'class-only': null,
      'lab-only': 'org-type',
      theirs: 'authority',
      // the fixture's own, held by somebody else
      Local: 'org-type',
    })
    // somewhere the giver's own office does not reach, nothing is theirs to give
    expect(said(far)).toMatchObject({ anywhere: 'authority', 'class-only': 'authority' })
    const named = new Map(near.map((role) => [role.name, role]))
    expect(named.get('class-only')!.orgTypeIds).toEqual([f.classType])
    // one that may be held anywhere may be held at every kind asked about
    expect(new Set(named.get('anywhere')!.orgTypeIds)).toEqual(new Set([f.unitType, f.classType]))
    expect(named.get('anywhere')!.codes).toEqual(['org.tree.manage'])
  })

  it('says of each pair what the write then does', async () => {
    const { said, done, together, written } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const rbac = yield* Rbac
          const thing = crypto.randomUUID()
          const pairs = [
            { userId: f.li, orgNodeId: f.klass },
            { userId: f.pupil, orgNodeId: f.klass },
            { userId: f.away, orgNodeId: f.klass },
            { userId: f.li, orgNodeId: f.child },
            { userId: f.li, orgNodeId: f.beyond },
            { userId: f.dean, orgNodeId: f.klass },
            { userId: crypto.randomUUID(), orgNodeId: f.klass },
            { userId: f.li, orgNodeId: crypto.randomUUID() },
          ]
          const said = yield* rbac.judgeAssignments({
            tenantId: f.tenant,
            actor: f.actor,
            roleId: f.roles.classOnly,
            pairs,
          })
          const give = (many: typeof pairs) =>
            rbac.createScopedAssignments({
              tenantId: f.tenant,
              actor: f.actor,
              resource: { namespace: 'probe', type: 'thing', id: thing },
              assignments: many.map((pair) => ({
                subjectId: pair.userId,
                roleId: f.roles.classOnly,
                orgNodeId: pair.orgNodeId,
                includeDescendants: true,
              })),
            })
          // what is refused for one is refused for all of them
          const together = yield* Effect.exit(give(pairs))
          const written = one<{ many: number }>(
            yield* runSql(sql`
              select count(*)::int as many from role_grants where resource_id = ${thing}`),
          ).many
          const done = yield* Effect.forEach(pairs, (pair) =>
            give([pair]).pipe(
              Effect.as(true),
              Effect.catch(() => Effect.succeed(false)),
            ),
          )
          return { said, done, together: together._tag, written }
        }),
      ),
    )
    expect(said).toEqual([
      null,
      'user-type',
      'person-disabled',
      'org-type',
      'authority',
      // what it carries is more than the giver has there themself
      'self-escalation',
      'unavailable',
      'unavailable',
    ])
    expect(done).toEqual(said.map((refusal) => refusal === null))
    expect([together, written]).toEqual(['Failure', 0])
  })

  it('makes and takes back many together, each in its own place and until its own time', async () => {
    const { ids, rows, trail, held, fell, left } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const rbac = yield* Rbac
          const thing = crypto.randomUUID()
          const resource = { namespace: 'probe', type: 'thing', id: thing }
          const people = yield* Effect.forEach(['Mo', 'Na', 'Ou'], (name) =>
            Effect.map(
              runSql(sql`
                insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                values (${f.tenant}, ${name}, ${f.userType}, ${f.root}) returning id`),
              (result) => one<{ id: string }>(result).id,
            ),
          )
          const until = Date.now() + 3_600_000
          const ids = yield* rbac.createScopedAssignments({
            tenantId: f.tenant,
            actor: f.actor,
            resource,
            assignments: people.flatMap((subjectId, n) => [
              {
                subjectId,
                roleId: f.roles.anywhere,
                orgNodeId: f.klass,
                includeDescendants: true,
                validUntil: until + n,
              },
              {
                subjectId,
                roleId: f.roles.anywhere,
                orgNodeId: f.child,
                includeDescendants: false,
              },
            ]),
          })
          const rows = all<Record<string, unknown>>(
            yield* runSql(sql`
              select g.id, u.display_name as name, n.name as unit, g.coverage,
                     (extract(epoch from g.valid_until) * 1000)::float8 - ${until}::float8 as until
              from role_grants g join users u on u.id = g.user_id join org_nodes n on n.id = g.org_node_id
              where g.resource_id = ${thing}`),
          )
          const trail = all<{ label: string }>(
            yield* runSql(sql`
              select target_label as label from audit_events
              where action_code = 'iam.role-grant.create' and target_id::text = any(${[...ids]})`),
          )
          const take = (assignmentIds: readonly string[]) =>
            rbac.revokeAssignments({
              tenantId: f.tenant,
              actor: f.actor,
              resource,
              assignmentIds,
              authority: 'appointment',
            })
          yield* take([ids[0]!])
          const held = yield* rbac.mayRevokeAssignments({
            tenantId: f.tenant,
            actor: { ...f.actor, userId: f.li },
            resource,
            assignmentIds: ids,
          })
          const fell = yield* take(ids)
          const left = one<{ many: number }>(
            yield* runSql(sql`
              select count(*)::int as many from role_grants
              where resource_id = ${thing} and revoked_at is null`),
          ).many
          return { ids, rows, trail, held, fell, left }
        }),
      ),
    )
    // each id is of the one it was asked for
    const of = new Map(rows.map((row) => [row['id'], row]))
    expect(ids.map((id) => of.get(id))).toMatchObject(
      ['Mo', 'Na', 'Ou'].flatMap((name, n) => [
        { name, unit: 'Class A', coverage: 'subtree', until: n },
        { name, unit: 'Child', coverage: 'self', until: null },
      ]),
    )
    expect(trail.map(({ label }) => label).toSorted()).toEqual(
      ['Mo', 'Mo', 'Na', 'Na', 'Ou', 'Ou'].map((name) => `${name} / anywhere`),
    )
    // somebody who appoints nobody may only close what is over already
    expect([...held]).toEqual([ids[0]])
    expect(new Set(fell)).toEqual(new Set(ids.slice(1)))
    expect(left).toBe(0)
  })
})

describe.runIf(postgresAvailable)('what a role no longer carries', () => {
  it('is written down when it is taken out, and when the role goes out of use', async () => {
    const db = await createTestContext('rbac-withdrawals')
    try {
      const { f, read, added } = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* seed()
            const access = yield* Access
            const roleId = f.plainRole
            // whole enough to be edited while it is in force
            yield* runSql(sql`
              insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
              values (${f.tenant}, ${roleId}, ${f.userType})`)
            yield* runSql(sql`
              insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
              select tenant_id, ${roleId}, org_type_id from org_nodes where id = ${f.root}`)
            const noted = Effect.fnUntraced(function* () {
              const rows = all<{ code: string; by: string }>(
                yield* runSql(sql`
                  select permission_code as code, withdrawn_by as by from role_permission_withdrawals
                  where role_id = ${roleId} order by withdrawn_at, permission_code`),
              )
              return rows.map((row) => `${row.code} ${row.by === f.user ? 'admin' : '?'}`)
            })
            const at = Effect.fnUntraced(function* () {
              return one<{ version: number }>(
                yield* runSql(sql`select version from roles where id = ${roleId}`),
              ).version
            })
            const set = (codes: readonly string[]) =>
              Effect.flatMap(at(), (version) =>
                access.roles.setPermissions(f.tenant, roleId, codes, version, f.principal),
              )
            const read: string[][] = []
            yield* set(['org.tree.manage', 'org.tree.read'])
            read.push(yield* noted())
            yield* set(['org.tree.read'])
            read.push(yield* noted())
            // the same one back is a new offer; that it was gone stays known
            yield* set(['org.tree.manage', 'org.tree.read'])
            read.push(yield* noted())
            yield* access.roles.setStatus(f.tenant, roleId, 'disabled', yield* at(), f.principal)
            read.push(yield* noted())
            // out of use it carries nothing that could be taken back from anybody
            yield* set(['org.tree.read'])
            read.push(yield* noted())
            const added = all<{ code: string; by: string | null }>(
              yield* runSql(sql`
                select p.code, rp.created_by as by from role_permissions rp
                join permissions p on p.id = rp.permission_id where rp.role_id = ${roleId}`),
            )
            return { f, read, added }
          }),
        ),
      )
      expect(read[0]).toEqual([])
      expect(read[1]).toEqual(['org.tree.manage admin'])
      expect(read[2]).toEqual(read[1])
      expect(read[3]).toEqual([
        'org.tree.manage admin',
        'org.tree.manage admin',
        'org.tree.read admin',
      ])
      expect(read[4]).toEqual(read[3])
      // and who put in what it does carry
      expect(added).toEqual([{ code: 'org.tree.read', by: f.user }])
    } finally {
      await db.dispose()
    }
  })
})
