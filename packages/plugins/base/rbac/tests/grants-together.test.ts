import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import type { Orm } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Access } from '../src/server/index.ts'
import { ok, run, seed, tagOf } from './support/rbac.ts'

// Many grants at once: one role given to several people, several taken back,
// and until when they are held - by the questions one grant is asked.

const DAY = 86_400_000
const SEARCH = { page: 1, limit: 50 }

/**
 * A tenant with a unit under another, three people and a role that may be held
 * at either; and somebody who appoints it for the lower unit and what is under.
 */
const world = Effect.gen(function* () {
  const f = yield* seed()
  const access = yield* Access
  const rbac = yield* Rbac
  const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
  const orgType = one<{ id: string }>(
    yield* runSql(sql`select id from org_types where tenant_id = ${f.tenant}`),
  ).id
  const person = (name: string, unit: string, over: { enabled?: boolean } = {}) =>
    Effect.map(
      runSql(sql`
        insert into users
          (tenant_id, display_name, business_no, user_type_id, primary_org_node_id, enabled)
        values (${f.tenant}, ${name}, ${`no-${name}`}, ${f.userType}, ${unit},
                ${over.enabled ?? true}) returning id`),
      (result) => one<{ id: string }>(result).id,
    )
  const ada = yield* person('Bea', f.root)
  const cid = yield* person('Cid', f.child)
  const gone = yield* person('Dot', f.child, { enabled: false })
  const lead = yield* person('Lead', f.child)
  const role = (code: string) =>
    access.roles.create(f.tenant, { code, name: code, kind: 'org' }, f.principal)
  const tutor = yield* role('tutor')
  const dean = yield* role('dean')
  yield* access.roles.changeRules(
    f.tenant,
    {
      permissions: {
        allow: [
          { roleId: tutor, code: 'org.tree.read' },
          { roleId: dean, code: 'iam.grant.manage' },
        ],
        forbid: [],
      },
      userTypes: {
        allow: [tutor, dean].map((roleId) => ({ roleId, userTypeId: f.userType })),
        forbid: [],
        everybody: [],
      },
      orgTypes: {
        allow: [tutor, dean].map((roleId) => ({ roleId, orgTypeId: orgType })),
        forbid: [],
        everywhere: [],
      },
      appointments: { allow: [{ roleId: dean, targetRoleId: tutor }], forbid: [] },
    },
    f.principal,
  )
  for (const id of [tutor, dean]) {
    const { role: read } = yield* access.roles.get(f.tenant, id, f.principal)
    yield* access.roles.setStatus(f.tenant, id, 'active', read.version, f.principal)
  }
  const give = (
    userIds: readonly string[],
    at: Parameters<typeof access.grants.giveMany>[1]['at'],
    { as = f.principal, validUntil = null as number | null, roleId = tutor } = {},
  ) => access.grants.giveMany(f.tenant, { roleId, userIds, at, validUntil }, as)
  yield* give(
    [lead],
    { kind: 'org-nodes', orgNodeIds: [f.child], coverage: 'subtree' },
    { roleId: dean },
  )
  const leading: Principal = { tenantId: f.tenant, userId: lead, sessionId: 's' }
  /** who holds the tutor's role, where and until when, as its own page reads it */
  const held = (search = '') =>
    Effect.gen(function* () {
      const { rows, total } = yield* access.grants.page(
        f.tenant,
        { roleId: tutor, ...(search === '' ? {} : { search }) },
        yield* access.grantScopeFor(f.principal),
        SEARCH,
      )
      return {
        total,
        rows: rows.map((row) => ({
          id: row.id,
          name: row.userDisplayName,
          at: row.orgNodeName,
          until: row.validUntil === null ? null : new Date(row.validUntil).getTime(),
        })),
      }
    })
  const revoke = (ids: readonly string[], as = f.principal) =>
    access.grants.revokeMany(f.tenant, ids, as, (tenantId) =>
      rbac.assertTenantKeepsAdministrator(tenantId),
    )
  return { ...f, access, one, bea: ada, cid, gone, lead, leading, tutor, dean, give, held, revoke }
})
type World = Effect.Success<typeof world>

const at = async <A>(
  name: string,
  body: (w: World) => Effect.Effect<A, unknown, Access | Rbac | Orm>,
) => {
  const db = await createTestContext(name)
  try {
    return ok(await run(db.url, Effect.flatMap(world, body)))
  } finally {
    await db.dispose()
  }
}

describe.runIf(postgresAvailable)('a role given to several people', () => {
  it('is theirs where each of them stands, and nothing more for whoever has it there', async () => {
    const answer = await at('grants-give', (w) =>
      Effect.gen(function* () {
        const until = Date.now() + 30 * DAY
        const own = { kind: 'own-unit', coverage: 'self' } as const
        const first = yield* w.give([w.bea, w.cid], own, { validUntil: until })
        const again = yield* w.give([w.bea, w.cid, w.lead], own)
        const held = yield* w.held()
        const found = yield* w.held('no-Cid')
        // at two units, one of which is nothing new
        const both = yield* w.give([w.cid], {
          kind: 'org-nodes',
          orgNodeIds: [w.root, w.child],
          coverage: 'self',
        })
        return { first, again, until, held, found, both, after: (yield* w.held('no-Cid')).rows }
      }),
    )
    expect(answer.first).toEqual({ given: 2, already: 0 })
    expect(answer.again).toEqual({ given: 1, already: 2 })
    expect(answer.held.rows.map(({ name, at, until }) => ({ name, at, until }))).toEqual([
      { name: 'Bea', at: 'Root', until: answer.until },
      { name: 'Cid', at: 'Child', until: answer.until },
      { name: 'Lead', at: 'Child', until: null },
    ])
    // found by the number as well as by the name
    expect(answer.found.rows.map(({ name }) => name)).toEqual(['Cid'])
    expect(answer.found.total).toBe(1)
    expect(answer.both).toEqual({ given: 1, already: 0 })
    expect(new Set(answer.after.map(({ at }) => at))).toEqual(new Set(['Child', 'Root']))
  })

  it('is offered at the units the giver reaches, saying where it can be held', async () => {
    const answer = await at('grants-places', (w) =>
      Effect.gen(function* () {
        const places = (as: Principal, roleId = w.tutor) =>
          Effect.gen(function* () {
            const scope = yield* w.access.grantScopeFor(as)
            const units = yield* w.access.grants.places(w.tenant, roleId, scope, 'en-US')
            return units.map(({ name, parentId, fits }) => ({ name, top: parentId === null, fits }))
          })
        yield* runSql(sql`delete from role_allowed_org_types where role_id = ${w.dean}`)
        return {
          all: yield* places(w.principal),
          lead: yield* places(w.leading),
          unfit: yield* places(w.leading, w.dean),
          tenant: yield* places(w.principal, w.role),
        }
      }),
    )
    expect(answer.all).toEqual([
      { name: 'Root', top: true, fits: true },
      { name: 'Child', top: false, fits: true },
    ])
    // where a giver's own part begins is at the top of what they are shown
    expect(answer.lead).toEqual([{ name: 'Child', top: true, fits: true }])
    expect(answer.unfit).toEqual([{ name: 'Child', top: true, fits: false }])
    expect(answer.tenant).toEqual([])
  })

  it('goes to all of them or to nobody, and says who cannot hold it and why', async () => {
    const answer = await at('grants-refused', (w) =>
      Effect.gen(function* () {
        const at = (...orgNodeIds: readonly string[]) =>
          ({ kind: 'org-nodes', orgNodeIds, coverage: 'self' }) as const
        const refused = yield* Effect.result(w.give([w.cid, w.gone], at(w.child)))
        // the unit above is out of the lead's reach, whoever it is for
        const outside = yield* Effect.result(
          w.give([w.bea], at(w.child, w.root), { as: w.leading }),
        )
        const over = yield* Effect.result(
          w.give([w.cid], { kind: 'own-unit', coverage: 'self' }, { validUntil: Date.now() - 1 }),
        )
        return { refused, outside, over: tagOf(over), held: yield* w.held() }
      }),
    )
    expect(answer.refused).toMatchObject({
      failure: {
        _tag: 'GRANTS_REFUSED',
        refusals: [{ displayName: 'Dot', refusal: 'person-disabled' }],
      },
    })
    expect(answer.outside).toMatchObject({
      failure: { refusals: [{ displayName: 'Bea', refusal: 'authority' }] },
    })
    expect(answer.over).toBe('GRANT_TERM_INVALID')
    expect(answer.held.total).toBe(0)
  })
})

describe.runIf(postgresAvailable)('several grants taken back', () => {
  it('go together, or none of them where one is not the reader’s to take', async () => {
    const answer = await at('grants-back', (w) =>
      Effect.gen(function* () {
        yield* w.give([w.bea, w.cid], { kind: 'own-unit', coverage: 'self' })
        const all = (yield* w.held()).rows.map(({ id }) => id)
        const refused = yield* Effect.result(w.revoke(all, w.leading))
        const kept = (yield* w.held()).total
        yield* w.revoke(all)
        // once more, there is nothing left of them to take
        yield* w.revoke(all)
        return { refused: tagOf(refused), kept, left: (yield* w.held()).total }
      }),
    )
    expect(answer).toEqual({ refused: 'ACCESS_DENIED', kept: 2, left: 0 })
  })

  it('keep the last administrator', async () => {
    const answer = await at('grants-back-last', (w) =>
      Effect.gen(function* () {
        const grant = w.one<{ id: string }>(
          yield* runSql(sql`select id from role_grants where role_id = ${w.role}`),
        ).id
        return tagOf(yield* Effect.result(w.revoke([grant])))
      }),
    )
    expect(answer).toBe('LAST_ADMINISTRATOR')
  })
})

describe.runIf(postgresAvailable)('until when a role is held', () => {
  it('is given and taken like the role itself, and nobody lengthens their own', async () => {
    const answer = await at('grants-term', (w) =>
      Effect.gen(function* () {
        const soon = Date.now() + 10 * DAY
        const later = soon + 100 * DAY
        const own = { kind: 'own-unit', coverage: 'self' } as const
        yield* w.give([w.cid, w.lead], own, { validUntil: soon })
        const byName = Object.fromEntries((yield* w.held()).rows.map((row) => [row.name, row.id]))
        const set = (ids: readonly string[], until: number | null, as = w.leading) =>
          w.access.grants.setTerm(w.tenant, ids, until, as)
        yield* set([byName['Cid']!], later)
        const mine = yield* Effect.result(set([byName['Lead']!], later))
        yield* set([byName['Lead']!], soon - DAY)
        const over = yield* Effect.result(set([byName['Cid']!], Date.now() - 1))
        yield* set([byName['Cid']!], null, w.principal)
        const { rows } = (yield* runSql(sql`
          select target_label as whose, details -> 'changes' as changes from audit_events
           where action_code = 'iam.role-grant.term' order by occurred_at, id`)) as {
          rows: { whose: string; changes: { field: string; from: unknown; to: unknown }[] }[]
        }
        return { mine, over, rows, held: yield* w.held(), soon, later }
      }),
    )
    expect(answer.mine).toMatchObject({ failure: { _tag: 'GRANT_TERM_INVALID', reason: 'own' } })
    expect(answer.over).toMatchObject({ failure: { _tag: 'GRANT_TERM_INVALID', reason: 'past' } })
    expect(answer.held.rows.map(({ name, until }) => ({ name, until }))).toEqual([
      { name: 'Cid', until: null },
      { name: 'Lead', until: answer.soon - DAY },
    ])
    const day = (until: number) => ({ kind: 'day', at: new Date(until - 1).toISOString() })
    expect(answer.rows).toEqual([
      {
        whose: 'Cid / tutor',
        changes: [{ field: 'until', from: day(answer.soon), to: day(answer.later) }],
      },
      {
        whose: 'Lead / tutor',
        changes: [{ field: 'until', from: day(answer.soon), to: day(answer.soon - DAY) }],
      },
      {
        whose: 'Cid / tutor',
        changes: [{ field: 'unlimited', from: day(answer.later), to: null }],
      },
    ])
  })
})

describe.runIf(postgresAvailable)('a role made after another', () => {
  it('is all that one is but its holders, and begins as a draft', async () => {
    const answer = await at('roles-copied', (w) =>
      Effect.gen(function* () {
        yield* w.give([w.cid], { kind: 'own-unit', coverage: 'self' })
        const copy = (name: string, roleId: string, whole: boolean) =>
          w.access.roles.createLike(
            w.tenant,
            { code: name.toLowerCase(), name, like: { roleId, whole } },
            w.principal,
          )
        const whole = yield* copy('Coach', w.tutor, true)
        const partly = yield* copy('Reader', w.tutor, false)
        const chief = yield* copy('Chief', w.dean, true)
        const admin = yield* Effect.result(copy('Second', w.role, true))
        const { roles } = yield* w.access.roles.rules(w.tenant, w.principal)
        const of = (id: string) => {
          const found = roles.find((one) => one.role.id === id)!
          return {
            status: found.role.status,
            codes: found.permissions.active,
            types: found.role.allowedUserTypes.length,
            units: found.role.allowedOrgTypes.length,
            appoints: found.appoints.toSorted(),
            people: found.people,
          }
        }
        return {
          whole: of(whole),
          partly: of(partly),
          chief: of(chief),
          dean: of(w.dean),
          admin: tagOf(admin),
          ids: { whole, tutor: w.tutor },
        }
      }),
    )
    const draft = { status: 'draft', codes: ['org.tree.read'], appoints: [], people: 0 }
    expect(answer.whole).toEqual({ ...draft, types: 1, units: 1 })
    expect(answer.partly).toEqual({ ...draft, types: 0, units: 0 })
    // whoever appoints the one appoints the other, and a copy of the appointer
    // appoints what it does
    const both = [answer.ids.whole, answer.ids.tutor].toSorted()
    expect(answer.dean.appoints).toEqual(both)
    expect(answer.chief).toMatchObject({ status: 'draft', appoints: both })
    expect(answer.admin).toBe('ROLE_IS_SYSTEM')
  })
})
