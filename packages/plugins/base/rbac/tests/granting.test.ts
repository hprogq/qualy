import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Access } from '../src/server/index.ts'
import { ok, run, seed, tagOf } from './support/rbac.ts'

// Who may give which role to whom, and where.

describe.runIf(postgresAvailable).concurrent('giving a role', () => {
  it('refuses a grant the caller has no authority to administer', async () => {
    const db = await createTestContext('effect-grant-authority')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          // the anchored user administers nothing: they hold org.tree.manage
          // at one node and no grant-management permission at all
          const refused = yield* Effect.result(
            access.grants.grant(
              f.tenant,
              { userId: f.user, roleId: f.role, target: { kind: 'tenant' } },
              f.anchored,
            ),
          )
          return tagOf(refused)
        }),
      )
      expect(ok(exit)).toBe('ACCESS_DENIED')
    } finally {
      await db.dispose()
    }
  })

  it('answers a duplicate grant as a conflict rather than a fault', async () => {
    // Nothing in the write reads existing grants and the insert has no ON
    // CONFLICT, so both runtimes reach the unique index. Without translation
    // the violation is a defect and a double-click answers 500.
    const db = await createTestContext('effect-grant-duplicate')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const orgType = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_types where tenant_id = ${f.tenant} and name = 'U'`,
            ),
          ).id
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            values (${f.tenant}, ${f.plainRole}, ${staff})`)
          yield* runSql(sql`
            insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
            values (${f.tenant}, ${f.plainRole}, ${orgType})`)
          const target = {
            kind: 'org-node' as const,
            orgNodeId: f.child,
            coverage: 'self' as const,
          }
          // to somebody other than the actor: handing a role to oneself is
          // refused before the insert this test is about
          yield* access.grants.grant(
            f.tenant,
            { userId: f.anchored.userId, roleId: f.plainRole, target },
            f.principal,
          )
          return yield* Effect.result(
            access.grants.grant(
              f.tenant,
              { userId: f.anchored.userId, roleId: f.plainRole, target },
              f.principal,
            ),
          )
        }),
      )
      expect(tagOf(ok(exit))).toBe('GRANT_EXISTS')
    } finally {
      await db.dispose()
    }
  })

  it('records the grant in the trail, attributed to whoever handed it out', async () => {
    const db = await createTestContext('effect-grant-audit')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const orgType = one<{ id: string }>(
            yield* runSql(sql`select org_type_id as id from org_nodes where id = ${f.child}`),
          ).id
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            values (${f.tenant}, ${f.plainRole}, ${staff})`)
          yield* runSql(sql`
            insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
            values (${f.tenant}, ${f.plainRole}, ${orgType})`)
          const grantId = yield* access.grants.grant(
            f.tenant,
            {
              userId: f.anchored.userId,
              roleId: f.plainRole,
              target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
            },
            f.principal,
          )
          const events = (yield* runSql<{
            action_code: string
            actor_user_id: string
            details: { userId?: string; roleId?: string }
          }>(sql`select action_code, actor_user_id, details from audit_events
              where tenant_id = ${f.tenant} and target_id = ${grantId}`)).rows
          return { events, actor: f.principal.userId, grantee: f.anchored.userId }
        }),
      )
      const { events, actor, grantee } = ok(exit)
      expect(events.map((event) => event.action_code)).toEqual(['iam.role-grant.create'])
      expect(events[0]!.actor_user_id).toBe(actor)
      expect(events[0]!.details.userId).toBe(grantee)
    } finally {
      await db.dispose()
    }
  })

  it('will not let a self-anchored grant administrator create a subtree grant', async () => {
    // Authority over grants answers to coverage, not just to the node.
    // Administering grants at one node alone must not be a way to create, or
    // quietly revoke, a grant that reaches its whole subtree.
    const db = await createTestContext('effect-grant-reach')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const orgType = one<{ id: string }>(
            yield* runSql(sql`select id from org_types where tenant_id = ${f.tenant} limit 1`),
          ).id
          // the role being handed out is an ordinary org role the granter holds
          yield* runSql(sql`
            insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
            values (${f.tenant}, ${f.plainRole}, ${orgType})`)
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            select ${f.tenant}, ${f.plainRole}, id from user_types
            where tenant_id = ${f.tenant} limit 1`)

          // The granter holds the role's own capability at SUBTREE reach, so
          // the escalation guard would allow a subtree grant. Only their
          // authority over grants is narrower, which is what this isolates.
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${f.plainRole}, ${f.child}, 'subtree')`)

          // the granter administers grants at the child node, self only
          const manage = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.grant.manage','iam','manage grants','org-node')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          const granterRole = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${f.tenant},'granter','Granter','org','active','explicit', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${granterRole}, ${manage})`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${granterRole}, ${f.child}, 'self')`)
          // and the office is theirs to appoint, so only the reach question
          // remains in play
          yield* runSql(sql`
            insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
            values (${f.tenant}, ${granterRole}, ${f.plainRole})`)

          const access = yield* Access
          const wide = yield* Effect.result(
            access.grants.grant(
              f.tenant,
              {
                userId: f.user,
                roleId: f.plainRole,
                target: { kind: 'org-node', orgNodeId: f.child, coverage: 'subtree' },
              },
              f.anchored,
            ),
          )
          const narrow = yield* Effect.result(
            access.grants.grant(
              f.tenant,
              {
                userId: f.user,
                roleId: f.plainRole,
                target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
              },
              f.anchored,
            ),
          )
          return { wide: tagOf(wide), narrow: narrow._tag }
        }),
      )
      const answer = ok(exit)
      // a self-coverage grant administrator may not hand out subtree reach
      expect(answer.wide).toBe('ACCESS_DENIED')
      expect(answer.narrow).toBe('Success')
    } finally {
      await db.dispose()
    }
  })

  it('offers no press over a grant that reaches further than the caller does', async () => {
    const db = await createTestContext('effect-grant-manageable-rank')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const f = yield* seed()
          const access = yield* Access
          const office = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
              values (${f.tenant}, 'tutor', 'Tutor', 'org', 'active', 'explicit', 'unrestricted')
              returning id`),
          ).id
          // one grant over the whole subtree, one over its node alone
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.user}, ${office}, ${f.child}, 'subtree')`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${office}, ${f.child}, 'self')`)
          // the caller may appoint tutors anywhere, so reach is the only
          // question left between the two rows
          const caller = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Caller', ${f.userType}, ${f.root}) returning id`),
          ).id
          const appointer = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
              values (${f.tenant}, 'appointer', 'Appointer', 'org', 'active', 'explicit',
                      'unrestricted')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
            values (${f.tenant}, ${appointer}, ${office})`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${caller}, ${appointer}, ${f.root}, 'subtree')`)

          // a caller who administers grants at that node and no further
          const atTheNode = {
            read: {
              tenantWide: false,
              anchors: [{ orgNodeId: f.child, coverage: 'subtree' as const }],
            },
            manage: {
              tenantWide: false,
              anchors: [{ orgNodeId: f.child, coverage: 'self' as const }],
            },
            tenantGrants: { read: false, manage: false },
            administrator: false,
            userId: caller,
          }
          const listed = yield* access.grants.list(f.tenant, { orgNodeId: f.child }, atTheNode)
          return listed.map((row) => ({ coverage: row.coverage, manageable: row.manageable }))
        }),
      )
      const rows = ok(exit)
      // The write compares the caller's reach against the grant's own, so a
      // press offered over the wider one is a press that answers 403.
      expect(rows.find((row) => row.coverage === 'self')?.manageable).toBe(true)
      expect(rows.find((row) => row.coverage === 'subtree')?.manageable).toBe(false)
    } finally {
      await db.dispose()
    }
  })

  it('offers only roles the write would actually accept, and says when nobody is there', async () => {
    const db = await createTestContext('effect-grant-options')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const orgType = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_types where tenant_id = ${f.tenant} and name = 'U'`,
            ),
          ).id
          // an active, assignable role nobody is eligible for: it must not be
          // offered, because the write would refuse it
          const ineligible = yield* access.roles.create(
            f.tenant,
            {
              code: 'closed',
              name: 'Closed',
              kind: 'org',
            },
            f.principal,
          )
          yield* runSql(sql`
            insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
            values (${f.tenant}, ${ineligible}, ${orgType})`)
          const known = one<{ id: string }>(
            yield* runSql(sql`select id from permissions where code = 'org.tree.read'`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${ineligible}, ${known})`)
          yield* runSql(sql`
            update roles set status = 'active' where id = ${ineligible}`)
          // and the seed's org role, which staff may hold at this node type
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            values (${f.tenant}, ${f.plainRole}, ${staff})`)
          yield* runSql(sql`
            insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
            values (${f.tenant}, ${f.plainRole}, ${orgType})`)

          // asked about somebody other than the asker: nothing is on offer
          // for oneself, and that refusal would drown the ones under test
          const offered = yield* access.grants.options(
            f.tenant,
            {
              userId: f.anchored.userId,
              target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
            },
            f.principal,
          )
          // a request naming somebody who is not there is told so, rather than
          // being handed an empty list that reads as a permission answer
          const absent = yield* Effect.result(
            access.grants.options(
              f.tenant,
              {
                userId: '00000000-0000-7000-8000-000000000000',
                target: { kind: 'tenant' },
              },
              f.principal,
            ),
          )
          // a caller who administers grants nowhere: nothing here is theirs
          // to give, and the list has to say so rather than offer a press
          // the write will answer 403 to
          const outOfReach = yield* access.grants.options(
            f.tenant,
            {
              userId: f.anchored.userId,
              target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
            },
            f.anchored,
          )
          return { offered, absent, outOfReach }
        }),
      )
      const answer = ok(exit)
      // every candidate comes back; only one of them can actually be given,
      // and the others say why so a screen can pass the reason on
      expect(
        answer.offered.filter((role) => role.refusal === null).map((role) => role.code),
      ).toEqual(['local'])
      expect(answer.offered.find((role) => role.code === 'closed')?.refusal).toBe('user-type')
      expect(tagOf(answer.absent)).toBe('GRANT_USER_NOT_FOUND')
      // the reach question does not depend on the role, so it is one answer
      // over the whole list rather than a press per candidate
      expect(answer.outOfReach.length).toBeGreaterThan(0)
      expect(answer.outOfReach.every((role) => role.refusal === 'authority')).toBe(true)
    } finally {
      await db.dispose()
    }
  })

  it('appoints only what a held rule names, from where it is held', async () => {
    const db = await createTestContext('effect-grant-rules')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const orgType = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_types where tenant_id = ${f.tenant} and name = 'U'`,
            ),
          ).id
          // a sibling subtree the actor does not stand over
          const other = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
              values (${f.tenant}, ${f.root}, ${orgType}, 'Other', 'r.o', 1) returning id`),
          ).id
          const permission = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'org', ${code}, 'org-node')
                on conflict (code) do update set code = excluded.code returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const manage = yield* permission('iam.grant.manage')
          const tree = yield* permission('org.tree.manage')
          const role = (code: string, permissions: readonly string[]) =>
            Effect.gen(function* () {
              const created = one<{ id: string }>(
                yield* runSql(sql`
                  insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', 'allow-list')
                  returning id`),
              ).id
              for (const id of permissions) {
                yield* runSql(sql`
                  insert into role_permissions (tenant_id, role_id, permission_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              yield* runSql(sql`
                insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
                values (${f.tenant}, ${created}, ${staff})`)
              yield* runSql(sql`
                insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
                values (${f.tenant}, ${created}, ${orgType})`)
              return created
            })
          // Three offices with distinct jobs, so each refusal isolates one
          // rule. `granter` carries grant administration everywhere, and
          // nothing else: WHERE is answered wherever it is asked, and never
          // by the office the rule hangs on. `college-admin` bears the rule
          // and covers the counsellor's authority; `counsellor` is what gets
          // handed out.
          const granter = yield* role('granter', [manage])
          const collegeAdmin = yield* role('college-admin', [tree])
          const counsellor = yield* role('counsellor', [tree])
          yield* runSql(sql`
            insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
            values (${f.tenant}, ${collegeAdmin}, ${counsellor})`)
          // a third person to appoint things to, of the admitted type
          const li = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Li', ${staff}, ${f.child}) returning id`),
          ).id
          // grant administration everywhere under the root; the appointing
          // office itself only over the child's subtree
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${granter}, ${f.root}, 'subtree')`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${collegeAdmin}, ${f.child}, 'subtree')`)

          const grant = (input: {
            userId: string
            roleId: string
            orgNodeId: string
            by: Principal
          }) =>
            Effect.result(
              access.grants.grant(
                f.tenant,
                {
                  userId: input.userId,
                  roleId: input.roleId,
                  target: { kind: 'org-node', orgNodeId: input.orgNodeId, coverage: 'self' },
                },
                input.by,
              ),
            )

          return {
            // the edge names counsellor, the holding stands over the child
            ruled: (yield* grant({
              userId: li,
              roleId: counsellor,
              orgNodeId: f.child,
              by: f.anchored,
            }))._tag,
            // no edge names college-admin: full authority, not their office
            // to fill - the question no-escalation cannot ask
            peer: tagOf(
              yield* grant({
                userId: li,
                roleId: collegeAdmin,
                orgNodeId: f.child,
                by: f.anchored,
              }),
            ),
            // the edge is held through a grant that does not stand over
            // there: grant administration reaches the sibling, the
            // appointing office does not
            elsewhere: tagOf(
              yield* grant({ userId: li, roleId: counsellor, orgNodeId: other, by: f.anchored }),
            ),
            // taking the office oneself: allowed, because counsellor adds
            // nothing anchored's own holdings do not already cover there
            themselves: (yield* grant({
              userId: f.anchored.userId,
              roleId: counsellor,
              orgNodeId: f.child,
              by: f.anchored,
            }))._tag,
            // the canonical administrator appoints without edges, being what
            // it is - while eligibility still holds (the admin is not staff
            // by type here, so the person checked is Li, not the actor)
            canonical: (yield* grant({
              userId: li,
              roleId: collegeAdmin,
              orgNodeId: f.child,
              by: f.principal,
            }))._tag,
            offered: (yield* access.grants.options(
              f.tenant,
              {
                userId: li,
                target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
              },
              f.anchored,
            )).map((candidate) => ({ code: candidate.code, refusal: candidate.refusal })),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.ruled).toBe('Success')
      expect(answer.peer).toBe('GRANT_RULE_REFUSED')
      expect(answer.elsewhere).toBe('GRANT_RULE_REFUSED')
      expect(answer.themselves).toBe('Success')
      expect(answer.canonical).toBe('Success')
      // the picker tells the same truth the write does
      expect(answer.offered.find((role) => role.code === 'counsellor')?.refusal).toBeNull()
      expect(answer.offered.find((role) => role.code === 'college-admin')?.refusal).toBe(
        'authority',
      )
    } finally {
      await db.dispose()
    }
  })

  it('says an office the caller fills does not fit the unit, and one never theirs is theirs to lack', async () => {
    const db = await createTestContext('effect-grant-refusals')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const unitType = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_types where tenant_id = ${f.tenant} and name = 'U'`,
            ),
          ).id
          // a kind of unit the child is not
          const classType = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_types (tenant_id, name) values (${f.tenant}, 'V') returning id`),
          ).id
          const permission = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'org', ${code}, 'org-node')
                on conflict (code) do update set code = excluded.code returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const manage = yield* permission('iam.grant.manage')
          const tree = yield* permission('org.tree.manage')
          const role = (
            code: string,
            permissions: readonly string[],
            admits: { userTypes: readonly string[]; orgTypes: readonly string[] },
          ) =>
            Effect.gen(function* () {
              const created = one<{ id: string }>(
                yield* runSql(sql`
                  insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', 'allow-list')
                  returning id`),
              ).id
              for (const id of permissions) {
                yield* runSql(sql`
                  insert into role_permissions (tenant_id, role_id, permission_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              for (const id of admits.userTypes) {
                yield* runSql(sql`
                  insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              for (const id of admits.orgTypes) {
                yield* runSql(sql`
                  insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              return created
            })
          const here = { userTypes: [staff], orgTypes: [unitType] }
          const granter = yield* role('granter', [manage], here)
          const collegeAdmin = yield* role('college-admin', [tree], here)
          // theirs to fill, and fits
          const counsellor = yield* role('counsellor', [tree], here)
          // theirs to fill, but only at another kind of unit
          const monitor = yield* role('monitor', [tree], {
            userTypes: [staff],
            orgTypes: [classType],
          })
          // never theirs to fill, and not for staff either: the reader's
          // question stops at the first, which is what it is told
          const foreign = yield* role('foreign', [tree], { userTypes: [], orgTypes: [unitType] })
          for (const target of [counsellor, monitor]) {
            yield* runSql(sql`
              insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
              values (${f.tenant}, ${collegeAdmin}, ${target})`)
          }
          const li = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Li', ${staff}, ${f.child}) returning id`),
          ).id
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${granter}, ${f.root}, 'subtree')`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${collegeAdmin}, ${f.child}, 'subtree')`)
          // held inside one object only, which makes nobody its holder in the
          // organization
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage,
                                     resource_namespace, resource_type, resource_id)
            values (${f.tenant}, ${f.anchored.userId}, ${foreign}, ${f.child}, 'self',
                    'assessment', 'batch', ${f.child})`)
          const offered = yield* access.grants.options(
            f.tenant,
            { userId: li, target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' } },
            f.anchored,
          )
          const monitorWrite = tagOf(
            yield* Effect.result(
              access.grants.grant(
                f.tenant,
                {
                  userId: li,
                  roleId: monitor,
                  target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
                },
                f.anchored,
              ),
            ),
          )
          return {
            refusals: Object.fromEntries(offered.map((role) => [role.code, role.refusal])),
            held: Object.fromEntries(offered.map((role) => [role.code, role.held])),
            monitorWrite,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.refusals['counsellor']).toBeNull()
      // said as the unit's kind, not the person's: the person fits it
      expect(answer.refusals['monitor']).toBe('org-type')
      // and the write refuses it for the same reason
      expect(answer.monitorWrite).toBe('GRANT_NOT_ELIGIBLE')
      // asked in the write's own order: not theirs to fill comes first
      expect(answer.refusals['foreign']).toBe('authority')
      // An office the reader holds and may not fill is one they will look
      // for, and is marked so; one they neither hold nor fill is not.
      expect(answer.refusals['college-admin']).toBe('authority')
      expect(answer.held['college-admin']).toBe(true)
      expect(answer.held['foreign']).toBe(false)
      expect(answer.held['counsellor']).toBe(false)
    } finally {
      await db.dispose()
    }
  })

  it('lets a grant to another exceed the granter, and a grant to oneself never', async () => {
    const db = await createTestContext('effect-grant-appointment')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staffType = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const orgType = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_types where tenant_id = ${f.tenant} and name = 'U'`,
            ),
          ).id
          const permission = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'org', ${code}, 'org-node')
                on conflict (code) do update set code = excluded.code returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const manage = yield* permission('iam.grant.manage')
          const review = yield* permission('org.tree.read')
          const role = (code: string, permissions: readonly string[]) =>
            Effect.gen(function* () {
              const created = one<{ id: string }>(
                yield* runSql(sql`
                  insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', 'allow-list')
                  returning id`),
              ).id
              for (const id of permissions) {
                yield* runSql(sql`
                  insert into role_permissions (tenant_id, role_id, permission_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              yield* runSql(sql`
                insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
                values (${f.tenant}, ${created}, ${staffType})`)
              yield* runSql(sql`
                insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
                values (${f.tenant}, ${created}, ${orgType})`)
              return created
            })
          // the personnel office: grant administration, an appointment edge,
          // and NONE of the reviewer's own capability - the model this
          // re-ruling exists for
          const personnel = yield* role('personnel', [manage])
          const reviewer = yield* role('reviewer', [review])
          yield* runSql(sql`
            insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
            values (${f.tenant}, ${personnel}, ${reviewer})`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${personnel}, ${f.root}, 'subtree')`)
          const li = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Li', ${staffType}, ${f.child}) returning id`),
          ).id
          const grant = (userId: string, by: Principal) =>
            Effect.result(
              access.grants.grant(
                f.tenant,
                {
                  userId,
                  roleId: reviewer,
                  target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
                },
                by,
              ),
            )
          // appointing another needs no personal share of the office's
          // duties: the edge IS the authority
          const appointed = (yield* grant(li, f.anchored))._tag
          // taking it oneself is the one grant that would grow its taker,
          // and it is refused with no escape
          const themselves = tagOf(yield* grant(f.anchored.userId, f.anchored))
          // the canonical administrator holds everything, so taking a
          // business identity adds nothing and goes through - the whole
          // "the admin wants to sit in a review chain" scenario
          const canonicalSelf = (yield* grant(f.user, f.principal))._tag
          const offered = yield* access.grants.options(
            f.tenant,
            {
              userId: f.anchored.userId,
              target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
            },
            f.anchored,
          )
          return {
            appointed,
            themselves,
            canonicalSelf,
            selfOffer: offered.find((candidate) => candidate.code === 'reviewer')?.refusal,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.appointed).toBe('Success')
      expect(answer.themselves).toBe('GRANT_ESCALATION_REFUSED')
      expect(answer.canonicalSelf).toBe('Success')
      // the picker names the self case its own thing, not a missing office
      expect(answer.selfOffer).toBe('self-escalation')
    } finally {
      await db.dispose()
    }
  })

  it('refuses a self-grant that would take an office’s appointment edges', async () => {
    const db = await createTestContext('effect-grant-self-appointment')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const permission = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'org', ${code}, 'org-node')
                on conflict (code) do update set code = excluded.code returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const manage = yield* permission('iam.grant.manage')
          const tree = yield* permission('org.tree.read')
          const role = (code: string, permissions: readonly string[]) =>
            Effect.gen(function* () {
              const created = one<{ id: string }>(
                yield* runSql(sql`
                  insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                     eligibility_mode, anchor_mode)
                  values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit',
                          'unrestricted', 'unrestricted')
                  returning id`),
              ).id
              for (const id of permissions) {
                yield* runSql(sql`
                  insert into role_permissions (tenant_id, role_id, permission_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              return created
            })
          const edge = (granter: string, target: string) =>
            runSql(sql`
              insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
              values (${f.tenant}, ${granter}, ${target})`)
          // Three personnel offices differing only in their edges, which is
          // the shape the design recommends: every granter carries the same
          // grant administration, so a permission comparison between two of
          // them is a guaranteed no-op.
          const outer = yield* role('office-outer', [manage])
          const middle = yield* role('office-middle', [manage])
          const inner = yield* role('office-inner', [tree])
          yield* edge(outer, middle)
          yield* edge(middle, inner)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${outer}, ${f.root}, 'subtree')`)
          const li = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Li', ${staff}, ${f.child}) returning id`),
          ).id
          const take = (userId: string) =>
            Effect.result(
              access.grants.grant(
                f.tenant,
                {
                  userId,
                  roleId: middle,
                  target: { kind: 'org-node', orgNodeId: f.root, coverage: 'subtree' },
                },
                f.anchored,
              ),
            )
          const themselves = yield* take(f.anchored.userId)
          const offered = yield* access.grants.options(
            f.tenant,
            {
              userId: f.anchored.userId,
              target: { kind: 'org-node', orgNodeId: f.root, coverage: 'subtree' },
            },
            f.anchored,
          )
          // appointing somebody else into the office is untouched: a
          // third-party grant is the appointment graph's call alone
          const another = yield* take(li)
          // and once she may appoint the inner office directly, taking the
          // middle one adds nothing left to add
          yield* edge(outer, inner)
          const afterEdge = yield* take(f.anchored.userId)
          return {
            themselves: tagOf(themselves),
            withheld: (themselves as { failure?: { permissions?: readonly string[] } }).failure
              ?.permissions,
            offer: offered.find((candidate) => candidate.code === 'office-middle')?.refusal,
            another: another._tag,
            afterEdge: afterEdge._tag,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.themselves).toBe('GRANT_ESCALATION_REFUSED')
      // the refusal says appointment authority was what would have been
      // gained, and says it without naming an office: the payload crosses to
      // a client, and which offices exist is an identity, not a capability
      expect(answer.withheld).toEqual(['appointment-authority'])
      // the picker refuses it for the same reason the write does
      expect(answer.offer).toBe('self-escalation')
      expect(answer.another).toBe('Success')
      expect(answer.afterEdge).toBe('Success')
    } finally {
      await db.dispose()
    }
  })

  it('refuses a self-grant that widens an appointing office from its node to the subtree', async () => {
    const db = await createTestContext('effect-grant-self-appointment-coverage')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const permission = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'org', ${code}, 'org-node')
                on conflict (code) do update set code = excluded.code returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const manage = yield* permission('iam.grant.manage')
          const tree = yield* permission('org.tree.read')
          const role = (code: string, permissions: readonly string[]) =>
            Effect.gen(function* () {
              const created = one<{ id: string }>(
                yield* runSql(sql`
                  insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                     eligibility_mode, anchor_mode)
                  values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit',
                          'unrestricted', 'unrestricted')
                  returning id`),
              ).id
              for (const id of permissions) {
                yield* runSql(sql`
                  insert into role_permissions (tenant_id, role_id, permission_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              return created
            })
          const edge = (granter: string, target: string) =>
            runSql(sql`
              insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
              values (${f.tenant}, ${granter}, ${target})`)
          const outer = yield* role('office-outer', [manage])
          const middle = yield* role('office-middle', [manage])
          const inner = yield* role('office-inner', [tree])
          yield* edge(outer, middle)
          yield* edge(middle, inner)
          // she appoints the middle office across the root's subtree, and
          // already holds it herself - at the root alone
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${outer}, ${f.root}, 'subtree')`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${middle}, ${f.root}, 'self')`)
          const li = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Li', ${staff}, ${f.child}) returning id`),
          ).id
          const take = (userId: string, orgNodeId: string, coverage: 'self' | 'subtree') =>
            Effect.result(
              access.grants.grant(
                f.tenant,
                { userId, roleId: middle, target: { kind: 'org-node', orgNodeId, coverage } },
                f.anchored,
              ),
            )
          const widened = yield* take(f.anchored.userId, f.root, 'subtree')
          const offered = yield* access.grants.options(
            f.tenant,
            {
              userId: f.anchored.userId,
              target: { kind: 'org-node', orgNodeId: f.root, coverage: 'subtree' },
            },
            f.anchored,
          )
          // below the anchor her self holding appoints nobody either
          const below = yield* take(f.anchored.userId, f.child, 'self')
          // a third party is the appointment graph's call alone
          const another = yield* take(li, f.root, 'subtree')
          // once she holds the office across the subtree, taking it again at
          // a node inside that subtree adds nothing
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${middle}, ${f.root}, 'subtree')`)
          const inside = yield* take(f.anchored.userId, f.child, 'subtree')
          return {
            widened: tagOf(widened),
            withheld: (widened as { failure?: { permissions?: readonly string[] } }).failure
              ?.permissions,
            offer: offered.find((candidate) => candidate.code === 'office-middle')?.refusal,
            below: tagOf(below),
            another: another._tag,
            inside: inside._tag,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.widened).toBe('GRANT_ESCALATION_REFUSED')
      expect(answer.withheld).toEqual(['appointment-authority'])
      expect(answer.offer).toBe('self-escalation')
      expect(answer.below).toBe('GRANT_ESCALATION_REFUSED')
      expect(answer.another).toBe('Success')
      expect(answer.inside).toBe('Success')
    } finally {
      await db.dispose()
    }
  })

  it('lets a grant that ran out be given again, and still refuses a live duplicate', async () => {
    const db = await createTestContext('effect-grant-lapsed-slot')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const reviewer = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                 eligibility_mode, anchor_mode)
              values (${f.tenant}, 'reviewer', 'Reviewer', 'org', 'active', 'explicit',
                      'unrestricted', 'unrestricted')
              returning id`),
          ).id
          const batch = one<{ id: string }>(yield* runSql(sql`select uuidv7() as id`)).id
          const staff = (validUntil: number) =>
            Effect.result(
              Effect.map(
                rbac.createScopedAssignments({
                  tenantId: f.tenant,
                  resource: { namespace: 'assessment', type: 'batch', id: batch },
                  assignments: [
                    {
                      subjectId: f.anchored.userId,
                      roleId: reviewer,
                      orgNodeId: f.child,
                      includeDescendants: true,
                      validUntil,
                    },
                  ],
                  actor: f.principal,
                }),
                ([id]) => id!,
              ),
            )
          const first = yield* staff(Date.now() + 60_000)
          const firstId = first._tag === 'Success' ? first.success : null
          // the window closes: the grant is no authority any more, and no
          // screen lists it
          yield* runSql(sql`
            update role_grants set valid_until = now() - interval '1 second'
            where id = ${firstId}`)
          const again = yield* staff(Date.now() + 60_000)
          const lapsed = one<{ closed: boolean }>(
            yield* runSql(sql`
              select revoked_at = valid_until as closed from role_grants where id = ${firstId}`),
          )
          // the renewed grant is live, so the same one again is a duplicate
          const twice = yield* staff(Date.now() + 60_000)
          return {
            first: first._tag,
            again: again._tag,
            renewed: again._tag === 'Success' && again.success !== firstId,
            closed: lapsed.closed,
            twice: tagOf(twice),
            reason: (twice as { failure?: { reason?: string } }).failure?.reason,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.first).toBe('Success')
      expect(answer.again).toBe('Success')
      expect(answer.renewed).toBe(true)
      // closed at the moment it lapsed, not rewritten as withdrawn now
      expect(answer.closed).toBe(true)
      expect(answer.twice).toBe('ACCESS_DENIED')
      expect(answer.reason).toBe('scoped grant refused: GRANT_EXISTS')
    } finally {
      await db.dispose()
    }
  })
})
