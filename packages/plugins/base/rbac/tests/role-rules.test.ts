import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import type { Orm } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Access } from '../src/server/index.ts'
import { ok, run, seed, tagOf } from './support/rbac.ts'

// The rules of several roles, read as one and changed in one saving: what they
// carry, who may hold them and where, and which roles they may appoint to.

type Changes = Parameters<Access['Service']['roles']['changeRules']>[1]

/** one saving, of which most says nothing */
const changing = (said: { [Part in keyof Changes]?: Partial<Changes[Part]> }): Changes => ({
  permissions: { allow: [], forbid: [], ...said.permissions },
  userTypes: { allow: [], forbid: [], everybody: [], ...said.userTypes },
  orgTypes: { allow: [], forbid: [], everywhere: [], ...said.orgTypes },
  appointments: { allow: [], forbid: [], ...said.appointments },
})

/** a tenant with two roles of units, both still drafts, and what reads and changes them */
const world = Effect.gen(function* () {
  const f = yield* seed()
  const access = yield* Access
  const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
  const orgType = one<{ id: string }>(
    yield* runSql(sql`select id from org_types where tenant_id = ${f.tenant}`),
  ).id
  const guests = one<{ id: string }>(
    yield* runSql(sql`
      insert into user_types (tenant_id, code, name, placement_mode, sort_order)
      values (${f.tenant}, 'guest', 'Guests', 'unrestricted', 1) returning id`),
  ).id
  const make = (code: string, name: string) =>
    access.roles.create(f.tenant, { code, name, kind: 'org' }, f.principal)
  const dean = yield* make('dean', 'Dean')
  const tutor = yield* make('tutor', 'Tutor')
  const change = (said: Parameters<typeof changing>[0]) =>
    access.roles.changeRules(f.tenant, changing(said), f.principal)
  const read = (roleId: string) =>
    Effect.map(access.roles.rules(f.tenant, f.principal), ({ roles }) => {
      const { role, permissions, appoints, people, byUserType, byOrgType } = roles.find(
        (one) => one.role.id === roleId,
      )!
      return {
        codes: permissions.active,
        userTypes:
          role.eligibilityMode === 'unrestricted' ? 'any' : role.allowedUserTypes.toSorted(),
        orgTypes: role.anchorMode === 'unrestricted' ? 'any' : role.allowedOrgTypes,
        appoints,
        people,
        byUserType,
        byOrgType,
      }
    })
  /** the dean may hand out duties and appoints the tutor */
  const settle = change({
    permissions: {
      allow: [
        { roleId: dean, code: 'iam.grant.manage' },
        { roleId: tutor, code: 'org.tree.read' },
      ],
    },
    userTypes: { allow: [{ roleId: dean, userTypeId: f.userType }] },
    orgTypes: { allow: [{ roleId: dean, orgTypeId: orgType }] },
    appointments: { allow: [{ roleId: dean, targetRoleId: tutor }] },
  })
  return { ...f, access, one, orgType, guests, dean, tutor, change, read, settle }
})

const at = async <A>(
  name: string,
  body: (w: Effect.Success<typeof world>) => Effect.Effect<A, unknown, Access | Orm>,
) => {
  const db = await createTestContext(name)
  try {
    return ok(await run(db.url, Effect.flatMap(world, body)))
  } finally {
    await db.dispose()
  }
}

describe.runIf(postgresAvailable).concurrent('the rules of several roles', () => {
  it('are changed in one saving, a permission before the appointment that stands on it', async () => {
    const answer = await at('role-rules-together', (w) =>
      Effect.gen(function* () {
        yield* w.settle
        return { dean: yield* w.read(w.dean), tutor: yield* w.read(w.tutor), w }
      }),
    )
    expect(answer.dean).toMatchObject({
      codes: ['iam.grant.manage'],
      userTypes: [answer.w.userType],
      orgTypes: [answer.w.orgType],
      appoints: [answer.w.tutor],
    })
    expect(answer.tutor).toMatchObject({ codes: ['org.tree.read'], appoints: [] })
  })

  it('take an appointment away before the permission it stood on, and turn a pair round', async () => {
    const answer = await at('role-rules-order', (w) =>
      Effect.gen(function* () {
        yield* w.settle
        yield* w.change({
          permissions: {
            allow: [{ roleId: w.tutor, code: 'iam.grant.manage' }],
            forbid: [{ roleId: w.dean, code: 'iam.grant.manage' }],
          },
          appointments: {
            allow: [{ roleId: w.tutor, targetRoleId: w.dean }],
            forbid: [{ roleId: w.dean, targetRoleId: w.tutor }],
          },
        })
        return { dean: yield* w.read(w.dean), tutor: yield* w.read(w.tutor), w }
      }),
    )
    expect(answer.dean).toMatchObject({ codes: [], appoints: [] })
    expect(answer.tutor.appoints).toEqual([answer.w.dean])
  })

  it('happen all together or not at all', async () => {
    const answer = await at('role-rules-atomic', (w) =>
      Effect.gen(function* () {
        // Grace holds the plain role as one of the staff
        yield* w.change({
          userTypes: { allow: [{ roleId: w.plainRole, userTypeId: w.userType }] },
          orgTypes: { allow: [{ roleId: w.plainRole, orgTypeId: w.orgType }] },
        })
        const refused = yield* Effect.result(
          w.change({
            permissions: { allow: [{ roleId: w.tutor, code: 'org.tree.read' }] },
            userTypes: {
              allow: [{ roleId: w.plainRole, userTypeId: w.guests }],
              forbid: [{ roleId: w.plainRole, userTypeId: w.userType }],
            },
          }),
        )
        return {
          refused: tagOf(refused),
          tutor: yield* w.read(w.tutor),
          plain: yield* w.read(w.plainRole),
          w,
        }
      }),
    )
    expect(answer.refused).toBe('GRANT_STRANDED')
    expect(answer.tutor.codes).toEqual([])
    expect(answer.plain).toMatchObject({
      userTypes: [answer.w.userType],
      people: 1,
      byUserType: [{ id: answer.w.userType, people: 1 }],
      byOrgType: [{ id: answer.w.orgType, people: 1 }],
    })
  })

  it('write down who may still hold a role anybody could, once somebody may not', async () => {
    const answer = await at('role-rules-open', (w) =>
      Effect.gen(function* () {
        yield* w.change({ userTypes: { everybody: [{ roleId: w.tutor, on: true }] } })
        const open = (yield* w.read(w.tutor)).userTypes
        yield* w.change({
          userTypes: { forbid: [{ roleId: w.tutor, userTypeId: w.guests }] },
        })
        return { open, listed: (yield* w.read(w.tutor)).userTypes, w }
      }),
    )
    expect(answer.open).toBe('any')
    expect(answer.listed).toEqual([answer.w.userType])
  })

  it('leave on record what was added to each role and what was taken away, by name', async () => {
    const answer = await at('role-rules-recorded', (w) =>
      Effect.gen(function* () {
        yield* w.settle
        // asked for once more, nothing of it is a change
        yield* w.settle
        const { rows } = (yield* runSql(sql`
          select action_code as code, target_label as role, details -> 'changes' as changes
            from audit_events
           where tenant_id = ${w.tenant} and action_code like 'iam.role.%.update'
           order by occurred_at, id`)) as {
          rows: { code: string; role: string; changes: { field: string; to: unknown }[] }[]
        }
        return rows
      }),
    )
    expect(answer.map(({ code, role }) => `${role} ${code}`)).toEqual([
      'Dean iam.role.permissions.update',
      'Tutor iam.role.permissions.update',
      'Dean iam.role.eligibility.update',
      'Dean iam.role.appointment.update',
    ])
    // a permission is kept as the product's own words, said in the reader's language
    expect(answer[0]!.changes[0]).toMatchObject({ field: 'added', to: { kind: 'message' } })
    expect(answer[2]!.changes).toEqual([
      { field: 'userTypeAdded', from: null, to: 'Staff' },
      { field: 'orgTypeAdded', from: null, to: 'U' },
    ])
    expect(answer[3]!.changes).toEqual([{ field: 'added', from: null, to: 'Tutor' }])
  })
})
