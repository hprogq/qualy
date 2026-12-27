import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { permissions as orgPermissions } from '@qualy/plugin-org/permissions'
import { permissions as authPermissions } from '@qualy/plugin-auth/permissions'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { sql } from 'kysely'
import { Cause, Effect, Exit, Layer } from 'effect'
import { describe, expect, it } from 'vitest'
import type { PeopleChange } from '@qualy/auth-contract/changes'
import { loginDriversLayer, registerLoginDriver } from '@qualy/auth-contract/login'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { userActions } from '@qualy/plugin-auth/actions'
import { driver as localDriver } from '@qualy/plugin-auth-local'
import { secretsLayer } from '@qualy/plugin-secrets/testkit'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import { openWorkbook, readTable, sheetsOf } from '@qualy/spreadsheet'
import { AuthConfig } from '../src/server/auth-config.ts'
import { Iam, serviceLayer as authLayer } from '../src/server/index.ts'
import { authClosure } from './support/closure.ts'

// People as a table, and several of them changed at once.
//
// The table is what a reader may read, whatever they ask; what a column says it
// holds is of the rows the other columns let through. A change of many is each
// of them judged as one is judged alone, and all of them or nobody.

const catalog = compileCatalog([
  { owner: 'org', permissions: orgPermissions },
  { owner: 'auth', permissions: authPermissions },
  { owner: 'rbac', permissions: rbacPermissions },
])

const stack = (url: string) =>
  booted(
    authLayer.pipe(
      Layer.provideMerge(rbacLayer),
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'auth', actions: userActions },
                { owner: 'rbac', actions: accessActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(captchaLayer),
      Layer.provideMerge(secretsLayer),
      Layer.provideMerge(
        Layer.mergeAll(
          databaseFor(url, { entities: authClosure }),
          registerLoginDriver(localDriver).pipe(Layer.provideMerge(loginDriversLayer)),
          uiLayer,
          Layer.succeed(
            AuthConfig,
            AuthConfig.of({
              defaultTenantSlug: 'default',
              sessionTtlSeconds: 604_800,
              secureCookies: false,
              sessionCookieName: 'qualy_session',
            }),
          ),
        ),
      ),
    ),
    { catalog },
  )

const one = <T = { id: string }>(result: unknown) => (result as { rows: T[] }).rows[0]!

/**
 * A college with two classes, staff at the college and pupils in the classes;
 * the head reaches the college, the tutor the first class alone. The one door
 * finds people by their mailbox.
 */
const world = Effect.gen(function* () {
  const tenant = one(
    yield* runSql(sql`insert into tenants (slug, name) values ('t', 'T') returning id`),
  ).id
  yield* runSql(sql`
    insert into auth_providers (tenant_id, code, type, name, is_system)
    values (${tenant}, 'local', 'local', 'Local', true)`)
  const kind = (name: string) =>
    Effect.map(
      runSql(sql`insert into org_types (tenant_id, name) values (${tenant}, ${name}) returning id`),
      (made) => one(made).id,
    )
  const [collegeKind, classKind] = [yield* kind('College'), yield* kind('Class')]
  const unit = (name: string, path: string, of: string, parent: string | null) =>
    Effect.map(
      runSql(sql`
        insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
        values (${tenant}, ${parent}, ${of}, ${name}, ${path}::ltree,
                ${path.split('.').length - 1}) returning id`),
      (made) => one(made).id,
    )
  const college = yield* unit('College', 'c', collegeKind, null)
  const first = yield* unit('Class 1', 'c.one', classKind, college)
  const second = yield* unit('Class 2', 'c.two', classKind, college)
  const type = (code: string, sort: number, at: readonly string[]) =>
    Effect.gen(function* () {
      const { id } = one(
        yield* runSql(sql`
          insert into user_types (tenant_id, code, name, placement_mode, sort_order)
          values (${tenant}, ${code}, ${code}, 'allow-list', ${sort}) returning id`),
      )
      for (const orgTypeId of at) {
        yield* runSql(sql`
          insert into user_type_allowed_org_types (tenant_id, user_type_id, org_type_id)
          values (${tenant}, ${id}, ${orgTypeId})`)
      }
      return id
    })
  const staff = yield* type('staff', 2, [collegeKind, classKind])
  const pupil = yield* type('pupil', 1, [classKind])
  const person = (
    name: string,
    over: {
      no?: string
      at?: string
      type?: string
      email?: string | null
      enabled?: boolean
      came?: string
    } = {},
  ) =>
    Effect.gen(function* () {
      const { id } = one(
        yield* runSql(sql`
          insert into users (tenant_id, display_name, business_no, email, user_type_id,
                             primary_org_node_id, enabled)
          values (${tenant}, ${name}, ${over.no ?? null},
                  ${over.email === undefined ? `${name.toLowerCase()}@x.test` : over.email},
                  ${over.type ?? pupil}, ${over.at ?? first}, ${over.enabled ?? true})
          returning id`),
      )
      if (over.came !== undefined) {
        yield* runSql(sql`
          insert into sign_in_events
            (tenant_id, user_id, provider_id, provider_type, provider_code, outcome, occurred_at)
          select ${tenant}, ${id}, id, type, code, 'success', ${over.came}::timestamptz
            from auth_providers where tenant_id = ${tenant}`)
      }
      return id
    })
  const role = (code: string, codes: readonly string[], holds: readonly string[] | null) =>
    Effect.gen(function* () {
      const { id } = one(
        yield* runSql(sql`
          insert into roles (tenant_id, code, name, kind, status, permission_mode,
                             eligibility_mode, anchor_mode)
          values (${tenant}, ${code}, ${code}, 'org', 'active', 'explicit',
                  ${holds === null ? 'unrestricted' : 'allow-list'}, 'unrestricted')
          returning id`),
      )
      for (const permission of codes) {
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${tenant}, ${id}, p.id from permissions p where p.code = ${permission}`)
      }
      for (const userType of holds ?? []) {
        yield* runSql(sql`
          insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
          values (${tenant}, ${id}, ${userType})`)
      }
      return id
    })
  const give = (userId: string, roleId: string, at: string, coverage = 'subtree') =>
    runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${tenant}, ${userId}, ${roleId}, ${at}, ${coverage})`)
  const everyday = ['auth.user.read', 'auth.user.manage', 'auth.user.delete', 'iam.grant.manage']
  const running = yield* role('running', everyday, null)
  const monitor = yield* role('monitor', ['org.tree.read'], [pupil])
  yield* runSql(sql`
    insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
    values (${tenant}, ${running}, ${monitor})`)
  const head = yield* person('Head', {
    no: 'T1',
    at: college,
    type: staff,
    came: '2026-05-02T12:00:00Z',
  })
  yield* give(head, running, college)
  const tutor = yield* person('Tutor', { no: 'T2', at: college, type: staff })
  yield* give(tutor, running, first)
  const amy = yield* person('Amy', { no: 'S1', came: '2026-05-01T12:00:00Z' })
  yield* give(amy, monitor, first, 'self')
  const ben = yield* person('Ben', { no: 'S2', at: second })
  const cat = yield* person('Cat', { no: 'S3', email: null })
  const dot = yield* person('Dot', { no: 'S4', at: second, enabled: false })
  // the tenant keeps somebody who may do anything, whoever else is changed
  const chief = yield* person('Chief', { no: 'T9', at: college, type: staff })
  yield* runSql(sql`
    with made as (
      insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
      values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
      returning id)
    insert into role_grants (tenant_id, user_id, role_id)
    select ${tenant}, ${chief}, id from made`)
  const as = (userId: string): Principal => ({ tenantId: tenant, userId, sessionId: 's' })
  return {
    tenant,
    college,
    first,
    second,
    classKind,
    staff,
    pupil,
    head,
    tutor,
    amy,
    ben,
    cat,
    dot,
    monitor,
    running,
    as,
    give,
    person,
  }
})
type World = Effect.Success<typeof world>

const at = async <A>(
  name: string,
  body: (w: World, users: Iam['Service']['users']) => Effect.Effect<A, unknown, Iam | Orm>,
) => {
  const db = await createTestContext(name)
  try {
    const exit = await Effect.runPromiseExit(
      Effect.gen(function* () {
        const w = yield* world
        const { users } = yield* Iam
        return yield* body(w, users)
      }).pipe(Effect.provide(stack(db.url))),
    )
    if (Exit.isSuccess(exit)) return exit.value
    throw new Error(`expected success, got ${JSON.stringify(exit.cause)}`, {
      cause: Cause.squash(exit.cause),
    })
  } finally {
    await db.dispose()
  }
}

const saidOf = (result: { _tag: string; failure?: unknown }) => {
  const failure = result._tag === 'Failure' ? (result.failure as Record<string, unknown>) : {}
  return { tag: failure['_tag'], refusals: failure['refusals'] }
}

describe.runIf(postgresAvailable)('people as a table', () => {
  it('lists whom the reader reaches by their number, with where they stand and how', async () => {
    const { head, tutor } = await at('people-table-list', (w, users) =>
      Effect.gen(function* () {
        const read = (who: string) =>
          Effect.map(users.table(w.as(who), {}), (page) => ({
            total: page!.total,
            items: page!.items.map((one) => [
              one.displayName,
              one.unit.name,
              one.roles.map(({ name }) => name).join(),
              one.state,
              one.lastSignInAt?.slice(0, 10) ?? null,
            ]),
            units: page!.units.map(({ many }) => many).toSorted((a, b) => a - b),
          }))
        return { head: yield* read(w.head), tutor: yield* read(w.tutor) }
      }),
    )
    expect(head.items).toEqual([
      ['Amy', 'Class 1', 'monitor', 'active', '2026-05-01'],
      ['Ben', 'Class 2', '', 'never', null],
      // no door would find somebody without a mailbox
      ['Cat', 'Class 1', '', 'shut', null],
      ['Dot', 'Class 2', '', 'disabled', null],
      ['Head', 'College', 'running', 'active', '2026-05-02'],
      ['Tutor', 'College', 'running', 'never', null],
      ['Chief', 'College', 'Admin', 'never', null],
    ])
    expect(head.units).toEqual([2, 2, 3])
    // the tutor's own office is held at the college, which is beyond their reach
    expect(tutor.items.map(([name]) => name)).toEqual(['Amy', 'Cat'])
  })

  it('is narrowed by a column, and says what the others still hold', async () => {
    const answer = await at('people-table-narrowed', (w, users) =>
      Effect.gen(function* () {
        const read = (asked: Parameters<typeof users.table>[1]) =>
          Effect.map(users.table(w.as(w.head), asked), (page) => page!)
        const filter = (said: object) => JSON.stringify(said)
        const names = (page: { items: readonly { displayName: string }[] }) =>
          page.items.map(({ displayName }) => displayName)
        const pupils = yield* read({ filter: filter({ type: [w.pupil] }) })
        const state = pupils.facts.find(({ column }) => column === 'state')!
        return {
          pupils: names(pupils),
          states: Object.fromEntries(state.values.map(({ key, many }) => [key, many])),
          held: names(yield* read({ filter: filter({ role: [w.monitor] }) })),
          inClasses: names(yield* read({ filter: filter({ kind: [w.classKind] }), sort: '-name' })),
          // where one unit is chosen the others still say how many they have
          second: yield* Effect.map(read({ unitId: w.second }), (page) => ({
            names: names(page),
            units: page.units.length,
          })),
          latest: names(yield* read({ sort: '-last' })).slice(0, 2),
          found: names(yield* read({ search: 's3' })),
          numbers: yield* Effect.map(read({ numbers: 'S2,S9,T1' }), (page) => ({
            names: names(page),
            missing: page.missing,
          })),
          at: yield* Effect.map(read({ focus: w.dot, limit: '2' }), (page) => ({
            page: page.page,
            place: page.at?.place,
            next: page.at?.nextId === w.head,
          })),
          wrong: saidOf(yield* Effect.result(read({ filter: 'not json' }))).tag,
        }
      }),
    )
    expect(answer.pupils).toEqual(['Amy', 'Ben', 'Cat', 'Dot'])
    expect(answer.states).toEqual({ active: 1, never: 1, shut: 1, disabled: 1 })
    expect(answer.held).toEqual(['Amy'])
    expect(answer.inClasses).toEqual(['Dot', 'Cat', 'Ben', 'Amy'])
    expect(answer.second).toEqual({ names: ['Ben', 'Dot'], units: 3 })
    expect(answer.latest).toEqual(['Head', 'Amy'])
    expect(answer.found).toEqual(['Cat'])
    expect(answer.numbers).toEqual({ names: ['Ben', 'Head'], missing: ['S9'] })
    expect(answer.at).toEqual({ page: 2, place: 4, next: true })
    expect(answer.wrong).toBe('BAD_REQUEST')
  })
})

describe.runIf(postgresAvailable)('what a page of people knows beside them', () => {
  it('is the units and where each kind of people may stand, within reach', async () => {
    const { head, tutor } = await at('people-frame', (w, users) =>
      Effect.gen(function* () {
        const read = (who: string) =>
          Effect.map(users.frame(w.as(who), 'en-US'), (frame) => {
            const name = new Map(frame!.orgTypes.map((type) => [type.id, type.name]))
            return {
              units: frame!.units.map((unit) => [
                unit.name,
                unit.parentId === null,
                unit.manageable,
              ]),
              types: frame!.userTypes.map((type) => [
                type.name,
                type.stands?.map((id) => name.get(id)).toSorted(),
              ]),
              ways: frame!.ways.map(({ name: door, takes, by }) => [door, takes, by]),
            }
          })
        return { head: yield* read(w.head), tutor: yield* read(w.tutor) }
      }),
    )
    expect(head).toEqual({
      units: [
        ['College', true, true],
        ['Class 1', false, true],
        ['Class 2', false, true],
      ],
      types: [
        ['pupil', ['Class']],
        ['staff', ['Class', 'College']],
      ],
      ways: [['Local', null, 'email']],
    })
    // the tree begins where the reader's own part of it does
    expect(tutor.units).toEqual([['Class 1', true, true]])
  })
})

describe.runIf(postgresAvailable)('people as a file', () => {
  it('has whom the table lists, a column to each kind of unit they stand under', async () => {
    const { whole, part, recorded } = await at('people-file', (w, users) =>
      Effect.gen(function* () {
        const written = (
          who: string,
          asked: Pick<Parameters<typeof users.exportPeople>[1], 'unitId' | 'says' | 'sort'>,
        ) =>
          Effect.gen(function* () {
            const bytes = yield* users.exportPeople(
              w.as(who),
              { zone: 'Asia/Shanghai', ...asked },
              'en-US',
            )
            const book = yield* Effect.promise(() => openWorkbook(new Uint8Array(bytes!)))
            const { headers, rows } = readTable(book, sheetsOf(book)[0]!.name, { headerRow: 1 })
            return [
              headers.map(({ text }) => text),
              ...rows.map(({ cells }) => headers.map(({ column }) => cells[column] ?? '')),
            ]
          })
        const whole = yield* written(w.head, { says: ['unit', 'last', 'roles', 'state'] })
        const part = yield* written(w.tutor, { unitId: w.first, says: ['unit'], sort: '-name' })
        const acts = (yield* runSql(sql`
          select details from audit_events where action_code = 'auth.user.export'
           order by occurred_at`)) as { rows: { details: { rows: number } }[] }
        return { whole, part, recorded: acts.rows.map(({ details }) => details.rows) }
      }),
    )
    // (a moment is read back by its day)
    expect(whole.slice(0, 6)).toEqual([
      ['Name', 'Student/staff ID', 'College', 'Class', 'Unit', 'Roles', 'Last sign-in', 'Status'],
      ['Amy', 'S1', 'College', 'Class 1', 'Class 1', 'monitor', '2026-05-01', 'Active'],
      ['Ben', 'S2', 'College', 'Class 2', 'Class 2', '', '', 'Never signed in'],
      ['Cat', 'S3', 'College', 'Class 1', 'Class 1', '', '', 'Cannot sign in'],
      ['Dot', 'S4', 'College', 'Class 2', 'Class 2', '', '', 'Disabled'],
      ['Head', 'T1', 'College', '', 'College', 'running', '2026-05-02', 'Active'],
    ])
    // what stands above the reader's own part of the organization is not told
    expect(part).toEqual([
      ['Name', 'Student/staff ID', 'Class', 'Unit'],
      ['Cat', 'S3', 'Class 1', 'Class 1'],
      ['Amy', 'S1', 'Class 1', 'Class 1'],
    ])
    expect(recorded).toEqual([7, 2])
  })
})

describe.runIf(postgresAvailable)('several people changed at once', () => {
  const change = (kind: PeopleChange) => kind

  it('moves them all, with the roles they held where they were if that is said', async () => {
    const answer = await at('people-moved', (w, users) =>
      Effect.gen(function* () {
        const move = change({ kind: 'move', unitId: w.second, dropRoles: true })
        const userIds = [w.amy, w.ben, w.cat]
        const input = { userIds, change: move }
        const plan = yield* users.planChange(w.tenant, input, w.as(w.head))
        const done = yield* users.changePeople(w.tenant, input, w.as(w.head))
        const page = (yield* users.table(w.as(w.head), { unitId: w.second }))!
        const acts = (yield* runSql(sql`
          select action_code as code, target_label as whose, details -> 'changes' as changes
            from audit_events order by occurred_at, id`)) as {
          rows: { code: string; whose: string; changes: unknown }[]
        }
        return {
          changing: plan.changing.length,
          done,
          there: page.items.map(({ displayName }) => displayName),
          roles: page.items.flatMap(({ roles }) => roles),
          acts: acts.rows.toSorted((a, b) => a.whose.localeCompare(b.whose)),
        }
      }),
    )
    // somebody who is there already is changed in nothing
    expect(answer.changing).toBe(2)
    expect(answer.done).toEqual({ changed: 2 })
    expect(answer.there).toEqual(['Amy', 'Ben', 'Cat', 'Dot'])
    expect(answer.roles).toEqual([])
    const moved = [{ field: 'unit', from: 'Class 1', to: 'Class 2' }]
    expect(answer.acts).toEqual([
      { code: 'auth.user.move', whose: 'Amy', changes: moved },
      { code: 'iam.role-grant.revoke', whose: 'Amy / monitor', changes: null },
      { code: 'auth.user.move', whose: 'Cat', changes: moved },
    ])
  })

  it('changes nobody where one cannot be, and says who and why', async () => {
    const answer = await at('people-refused', (w, users) =>
      Effect.gen(function* () {
        const asked = (userIds: readonly string[], to: PeopleChange, who = w.head) =>
          Effect.map(
            Effect.result(users.changePeople(w.tenant, { userIds, change: to }, w.as(who))),
            saidOf,
          )
        const toCollege = change({ kind: 'move', unitId: w.college, dropRoles: false })
        const toStaff = (dropRoles: boolean) =>
          change({ kind: 'type', userTypeId: w.staff, unitId: null, dropRoles })
        const eve = yield* w.person('Eve', { no: 'T3', type: w.staff })
        yield* w.give(eve, w.running, w.first)
        return {
          // what somebody holds must be the tutor's to give for them to be the tutor's to change
          more: yield* asked([eve], { kind: 'status', status: 'disabled' }, w.tutor),
          // a pupil may stand in a class and nowhere else
          placement: yield* asked([w.amy, w.head], toCollege),
          // the office of a monitor is a pupil's
          roles: yield* asked([w.amy, w.ben], toStaff(false)),
          // the second class is beyond the tutor, and so is whoever stands there
          gone: yield* asked([w.amy, w.ben], { kind: 'status', status: 'disabled' }, w.tutor),
          nowhere: yield* asked(
            [w.amy],
            { kind: 'move', unitId: w.second, dropRoles: false },
            w.tutor,
          ),
          still: (yield* users.table(w.as(w.head), {}))!.items.map(({ state }) => state),
        }
      }),
    )
    const refused = (refusals: unknown[]) => ({ tag: 'PEOPLE_REFUSED', refusals })
    expect(answer.placement).toEqual(
      refused([expect.objectContaining({ displayName: 'Amy', refusal: 'placement' })]),
    )
    expect(answer.roles).toEqual(
      refused([expect.objectContaining({ displayName: 'Amy', refusal: 'roles' })]),
    )
    // somebody out of reach is not named, any more than somebody who is not there
    expect(answer.gone).toEqual(
      refused([expect.objectContaining({ displayName: '', refusal: 'gone' })]),
    )
    expect(answer.more).toEqual(
      refused([expect.objectContaining({ displayName: 'Eve', refusal: 'authority' })]),
    )
    expect(answer.nowhere.tag).toBe('ACCESS_DENIED')
    expect(answer.still.filter((state) => state === 'disabled')).toHaveLength(1)
  })

  it('gives them another type, and tells who could not come in any more', async () => {
    const answer = await at('people-typed', (w, users) =>
      Effect.gen(function* () {
        // the door takes pupils only
        yield* runSql(sql`
          update auth_providers set audience_mode = 'allow-list' where tenant_id = ${w.tenant}`)
        yield* runSql(sql`
          insert into auth_provider_user_types (tenant_id, auth_provider_id, user_type_id)
          select ${w.tenant}, id, ${w.pupil} from auth_providers where tenant_id = ${w.tenant}`)
        const input = {
          userIds: [w.amy, w.ben],
          change: change({
            kind: 'type',
            userTypeId: w.staff,
            unitId: w.college,
            dropRoles: true,
          }),
        }
        const plan = yield* users.planChange(w.tenant, input, w.as(w.head))
        yield* users.changePeople(w.tenant, input, w.as(w.head))
        const page = (yield* users.table(w.as(w.head), { numbers: 'S1,S2' }))!
        return {
          effects: plan.effects.map(({ key, due }) => [key, due]),
          people: page.items.map((one) => [one.userType.name, one.unit.name, one.state]),
        }
      }),
    )
    expect(answer.effects).toEqual([['auth/ways-in', true]])
    expect(answer.people).toEqual([
      ['staff', 'College', 'shut'],
      ['staff', 'College', 'shut'],
    ])
  })

  it('takes them out of service with their sessions, and back', async () => {
    const answer = await at('people-disabled', (w, users) =>
      Effect.gen(function* () {
        for (const userId of [w.amy, w.ben]) {
          yield* runSql(sql`
            insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
            select ${w.tenant}, ${userId}, id, ${`h-${userId}`}, now() + interval '1 day'
              from auth_providers where tenant_id = ${w.tenant}`)
        }
        const input = {
          userIds: [w.amy, w.ben, w.dot],
          change: change({ kind: 'status', status: 'disabled' }),
        }
        const plan = yield* users.planChange(w.tenant, input, w.as(w.head))
        yield* users.changePeople(w.tenant, input, w.as(w.head))
        const sessions = one<{ many: number }>(
          yield* runSql(sql`select count(*)::int as many from sessions`),
        ).many
        yield* users.changePeople(
          w.tenant,
          { ...input, change: { kind: 'status', status: 'active' } },
          w.as(w.head),
        )
        const states = (yield* users.table(w.as(w.head), { numbers: 'S1,S2,S4' }))!.items
        return {
          changing: plan.changing.length,
          effects: plan.effects.map(({ key }) => key),
          sessions,
          states: states.map(({ state }) => state),
        }
      }),
    )
    expect(answer).toEqual({
      changing: 2,
      effects: ['auth/sessions'],
      sessions: 0,
      states: ['active', 'never', 'never'],
    })
  })

  it('deletes them for good, with what they held', async () => {
    const answer = await at('people-deleted', (w, users) =>
      Effect.gen(function* () {
        const input = { userIds: [w.amy, w.dot], change: change({ kind: 'delete' }) }
        yield* users.changePeople(w.tenant, input, w.as(w.head))
        const again = yield* Effect.result(users.changePeople(w.tenant, input, w.as(w.head)))
        const held = one<{ many: number }>(
          yield* runSql(sql`
            select count(*)::int as many from role_grants
             where user_id = ${w.amy} and revoked_at is null`),
        ).many
        return {
          left: (yield* users.table(w.as(w.head), {}))!.total,
          held,
          again: saidOf(again).tag,
        }
      }),
    )
    expect(answer).toEqual({ left: 5, held: 0, again: 'PEOPLE_REFUSED' })
  })
})
