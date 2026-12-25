import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { UiAuthorizer } from '@qualy/plugin-ui-registry/server/authorizer'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Access } from '../src/server/index.ts'
import { ok, run, seed, tagOf } from './support/rbac.ts'

// Who may take a role back, and which grants they are shown.

describe.runIf(postgresAvailable).concurrent('taking a role back', () => {
  it('pushes grant visibility into the query, so a page is never silently short', async () => {
    // A page assembled and then filtered returns short pages and a cursor that
    // skips: the limit applies before the caller's authority is considered, so
    // rows they may not see consume their page. The filter therefore has to be
    // part of the statement, and this is the assertion that says so.
    const db = await createTestContext('effect-grant-reads')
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
          // a second org node beside the root's child, outside a self anchor
          const orgType = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_types where tenant_id = ${f.tenant} and name = 'U'`,
            ),
          ).id
          const far = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
              values (${f.tenant}, ${f.root}, ${orgType}, 'Far', 'r.f', 1) returning id`),
          ).id
          // a role anyone may hold, granted at both places
          const roleId = yield* access.roles.create(
            f.tenant,
            {
              code: 'local2',
              name: 'Local Two',
              kind: 'org',
            },
            f.principal,
          )
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            values (${f.tenant}, ${roleId}, ${staff})`)
          yield* runSql(sql`
            insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
            values (${f.tenant}, ${roleId}, ${orgType})`)
          for (const node of [f.child, far]) {
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.tenant}, ${f.user}, ${roleId}, ${node}, 'self')`)
          }

          // the administrator sees everything, including the tenant-wide grant
          const wide = yield* access.grantScopeFor(f.principal)
          const all = yield* access.grants.list(f.tenant, {}, wide)

          // a caller who administers grants only under r.c sees only those
          const narrow = {
            read: {
              tenantWide: false,
              anchors: [{ orgNodeId: f.child, coverage: 'self' as const }],
            },
            manage: { tenantWide: false, anchors: [] },
            tenantGrants: { read: false, manage: false },
            administrator: false,
            userId: f.anchored.userId,
          }
          const scoped = yield* access.grants.list(f.tenant, {}, narrow)
          // one row per page, to catch a filter applied after the limit
          const firstPage = yield* access.grants.list(f.tenant, {}, narrow, { limit: 1 })
          return { all: all.length, scoped, firstPage, child: f.child }
        }),
      )
      const answer = ok(exit)
      // both of this test's grants, the seed's anchored one, and the
      // tenant-wide one an anchor could never have expressed
      expect(answer.all).toBe(4)
      // exactly the grant under the anchorPolicy: not the tenant-wide one, whose
      // node is null and which no node anchor can reach, and not the one at
      // the sibling node
      expect(answer.scoped.map((row) => row.orgNodeId)).toEqual([answer.child])
      // may see it, may not change it: two permissions, two answers
      expect(answer.scoped[0]!.manageable).toBe(false)
      // the page is full, because the invisible rows never entered it
      expect(answer.firstPage).toHaveLength(1)
    } finally {
      await db.dispose()
    }
  })

  it('shows an administrator the grants they may revoke, without a second permission', async () => {
    const db = await createTestContext('rbac-grant-read-implied')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const permission = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'iam', ${code}, 'org-node')
                on conflict (code) do update set code = excluded.code returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const manage = yield* permission('iam.grant.manage')
          const office = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
              values (${f.tenant}, 'revoker', 'Revoker', 'org', 'active', 'explicit', 'unrestricted')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${office}, ${manage})`)
          // grant administration here, and no separate reading permission
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${office}, ${f.child}, 'subtree')`)
          return yield* access.grantScopeFor({
            tenantId: f.tenant,
            userId: f.anchored.userId,
            sessionId: 's',
          })
        }),
      )
      const scope = ok(exit)
      // being unable to see what you may revoke is not a narrower
      // permission, it is a blank screen with a button behind it
      expect(scope.manage.anchors.length).toBe(1)
      expect(scope.read.anchors.map((anchor) => anchor.orgNodeId)).toEqual(
        scope.manage.anchors.map((anchor) => anchor.orgNodeId),
      )
    } finally {
      await db.dispose()
    }
  })

  it('lets one shed one\u2019s own role with the authority any revocation takes', async () => {
    const db = await createTestContext('effect-grant-self')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const own = one<{ id: string }>(
            yield* runSql(sql`
              select id from role_grants
              where tenant_id = ${f.tenant} and user_id = ${f.anchored.userId}
                and role_id = ${f.plainRole}`),
          ).id
          const keeps = (tenantId: string) => rbac.assertTenantKeepsAdministrator(tenantId)
          // shedding a role grows nobody, so being one's own is no refusal -
          // but the ordinary administer-grants authority still gates it, and
          // this holder has none
          const unauthorized = tagOf(
            yield* Effect.result(access.grants.revoke(f.tenant, own, f.anchored, keeps)),
          )
          // with grant administration over the anchor, one's own goes like
          // anyone's
          const manage = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.grant.manage', 'rbac', 'manage', 'org-node')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          const steward = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${f.tenant}, 'steward', 'Steward', 'org', 'active', 'explicit', 'allow-list')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${steward}, ${manage})`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${steward}, ${f.root}, 'self')`)
          const shed = (yield* Effect.result(
            access.grants.revoke(f.tenant, own, f.anchored, keeps),
          ))._tag
          // withdrawn rather than deleted: the row says who took it back
          const kept = one<{ revoked: boolean; revokedBy: string | null }>(
            yield* runSql(sql`
              select revoked_at is not null as revoked, revoked_by as "revokedBy"
              from role_grants
              where tenant_id = ${f.tenant} and id = ${own}`),
          )
          // and the last administrator still cannot remove themselves: the
          // guard reads the state a removal would leave, not who asked
          const adminGrant = one<{ id: string }>(
            yield* runSql(sql`
              select id from role_grants
              where tenant_id = ${f.tenant} and user_id = ${f.user} and role_id = ${f.role}`),
          ).id
          const lastAdmin = tagOf(
            yield* Effect.result(access.grants.revoke(f.tenant, adminGrant, f.principal, keeps)),
          )
          return { unauthorized, shed, kept, shedder: f.anchored.userId, lastAdmin }
        }),
      )
      const answer = ok(exit)
      expect(answer.unauthorized).toBe('ACCESS_DENIED')
      expect(answer.shed).toBe('Success')
      expect(answer.kept).toEqual({ revoked: true, revokedBy: answer.shedder })
      expect(answer.lastAdmin).toBe('LAST_ADMINISTRATOR')
    } finally {
      await db.dispose()
    }
  })

  it('takes somebody else’s grant back only with the authority that would give it', async () => {
    const db = await createTestContext('effect-revoke-symmetry')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const orgType = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_types where tenant_id = ${f.tenant} and name = 'U'`,
            ),
          ).id
          const other = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
              values (${f.tenant}, ${f.root}, ${orgType}, 'Other', 'r.o', 1) returning id`),
          ).id
          const manage = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.grant.manage', 'rbac', 'manage', 'org-node')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          const role = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
                values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', 'unrestricted')
                returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          // grant administration over the whole tree, and the office that
          // appoints counsellors held over the child's subtree only
          const granter = yield* role('granter')
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${granter}, ${manage})`)
          const collegeAdmin = yield* role('college-admin')
          const counsellor = yield* role('counsellor')
          yield* runSql(sql`
            insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
            values (${f.tenant}, ${collegeAdmin}, ${counsellor})`)
          const hold = (userId: string, roleId: string, nodeId: string, coverage: string) =>
            Effect.map(
              runSql(sql`
                insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
                values (${f.tenant}, ${userId}, ${roleId}, ${nodeId}, ${coverage})
                returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          yield* hold(f.anchored.userId, granter, f.root, 'subtree')
          const ownOffice = yield* hold(f.anchored.userId, collegeAdmin, f.child, 'subtree')
          const li = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Li', ${f.userType}, ${f.child}) returning id`),
          ).id
          // what the anchored actor could appoint, what they could not, and
          // what they could appoint but not over there
          const appointable = yield* hold(li, counsellor, f.child, 'self')
          const peer = yield* hold(li, collegeAdmin, f.child, 'self')
          const elsewhere = yield* hold(li, counsellor, other, 'self')

          const keeps = (tenantId: string) => rbac.assertTenantKeepsAdministrator(tenantId)
          const revoke = (grantId: string, by: Principal) =>
            Effect.map(Effect.result(access.grants.revoke(f.tenant, grantId, by, keeps)), tagOf)
          const standing = (grantId: string) =>
            Effect.map(
              runSql(sql`
                select revoked_at is null as live from role_grants
                where tenant_id = ${f.tenant} and id = ${grantId}`),
              (result) => one<{ live: boolean }>(result).live,
            )
          // the press the screen offers, before anything is pressed
          const offered = Object.fromEntries(
            (yield* access.grants.list(f.tenant, {}, yield* access.grantScopeFor(f.anchored)))
              .filter((row) => [appointable, peer, elsewhere, ownOffice].includes(row.id))
              .map((row) => [row.id, row.manageable]),
          )
          const refused = {
            peer: yield* revoke(peer, f.anchored),
            elsewhere: yield* revoke(elsewhere, f.anchored),
          }
          const untouched = {
            peer: yield* standing(peer),
            elsewhere: yield* standing(elsewhere),
          }
          return {
            offered: {
              appointable: offered[appointable],
              peer: offered[peer],
              elsewhere: offered[elsewhere],
              own: offered[ownOffice],
            },
            refused,
            untouched,
            appointable: yield* revoke(appointable, f.anchored),
            // the administrator appoints everything, so takes anything back
            canonical: yield* revoke(peer, f.principal),
            // one's own office goes without appointing it
            own: yield* revoke(ownOffice, f.anchored),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.offered).toEqual({
        appointable: true,
        peer: false,
        elsewhere: false,
        own: true,
      })
      expect(answer.refused).toEqual({
        peer: 'GRANT_RULE_REFUSED',
        elsewhere: 'GRANT_RULE_REFUSED',
      })
      expect(answer.untouched).toEqual({ peer: true, elsewhere: true })
      expect(answer.appointable).toBeUndefined()
      expect(answer.canonical).toBeUndefined()
      expect(answer.own).toBeUndefined()
    } finally {
      await db.dispose()
    }
  })

  // The door an object's owner takes a confined grant back through asked
  // nothing at all: whoever could reach the owner's removal emptied offices
  // they could never have filled, while the grants API refused the same.
  it('takes a confined grant back through its owner with the authority that would give it', async () => {
    const db = await createTestContext('effect-revoke-confined')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const manage = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.grant.manage', 'rbac', 'manage', 'org-node')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          const role = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
                values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', 'unrestricted')
                returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          // grant administration over the whole tree, and the office that
          // appoints counsellors, both held by the anchored actor
          const granter = yield* role('granter')
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${granter}, ${manage})`)
          const collegeAdmin = yield* role('college-admin')
          const counsellor = yield* role('counsellor')
          yield* runSql(sql`
            insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
            values (${f.tenant}, ${collegeAdmin}, ${counsellor})`)
          const batch = '11111111-1111-4111-8111-111111111111'
          const otherBatch = '22222222-2222-4222-8222-222222222222'
          const hold = (
            userId: string,
            roleId: string,
            nodeId: string,
            resourceId: string | null,
            term: 'current' | 'lapsed' | 'pending' = 'current',
          ) =>
            Effect.map(
              runSql(sql`
                insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage,
                                         resource_namespace, resource_type, resource_id,
                                         valid_from, valid_until)
                values (${f.tenant}, ${userId}, ${roleId}, ${nodeId}, 'subtree',
                        ${resourceId === null ? null : 'assessment'},
                        ${resourceId === null ? null : 'batch'}, ${resourceId},
                        ${term === 'pending' ? sql`now() + interval '1 day'` : null},
                        ${term === 'lapsed' ? sql`now() - interval '1 day'` : null})
                returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          yield* hold(f.anchored.userId, granter, f.root, null)
          yield* hold(f.anchored.userId, collegeAdmin, f.root, null)
          const li = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Li', ${f.userType}, ${f.child}) returning id`),
          ).id
          const wang = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Wang', ${f.userType}, ${f.child}) returning id`),
          ).id
          // an office the actor appoints, one they do not, the same one run
          // out, the same one not begun yet, one confined to another object,
          // and one confined to nothing
          const appointable = yield* hold(li, counsellor, f.child, batch)
          const peer = yield* hold(li, collegeAdmin, f.child, batch)
          const lapsedPeer = yield* hold(li, collegeAdmin, f.root, batch, 'lapsed')
          const pendingPeer = yield* hold(wang, collegeAdmin, f.child, batch, 'pending')
          const elsewhere = yield* hold(li, counsellor, f.root, otherBatch)
          const general = yield* hold(li, collegeAdmin, f.root, null)
          const named = { appointable, peer, lapsedPeer, pendingPeer, elsewhere, general }
          // the removals an owner's screen offers, before anything is pressed
          const offered = (actor: Principal, ids: readonly string[]) =>
            Effect.map(
              rbac.mayRevokeAssignments({
                tenantId: f.tenant,
                actor,
                resource: { namespace: 'assessment', type: 'batch', id: batch },
                assignmentIds: ids,
              }),
              (revocable) =>
                Object.entries(named)
                  .filter(([, id]) => revocable.has(id))
                  .map(([name]) => name),
            )
          const offeredToAnchored = yield* offered(f.anchored, Object.values(named))
          const offeredToCanonical = yield* offered(f.principal, Object.values(named))

          const take = (
            grantId: string,
            actor: Principal,
            authority: 'appointment' | 'record-closing',
            resourceId = batch,
          ) =>
            Effect.map(
              Effect.result(
                rbac.revokeAssignments({
                  tenantId: f.tenant,
                  assignmentIds: [grantId],
                  resource: { namespace: 'assessment', type: 'batch', id: resourceId },
                  actor,
                  authority,
                }),
              ),
              (result) =>
                result._tag === 'Success'
                  ? result.success.length === 1
                  : (result.failure as { _tag: string; reason: string }),
            )
          const live = (grantId: string) =>
            Effect.map(
              runSql(sql`
                select revoked_at is null as live from role_grants
                where tenant_id = ${f.tenant} and id = ${grantId}`),
              (result) => one<{ live: boolean }>(result).live,
            )

          const refused = yield* take(peer, f.anchored, 'appointment')
          const stillThere = yield* live(peer)
          return {
            offeredToAnchored,
            offeredToCanonical,
            refused,
            stillThere,
            appointable: yield* take(appointable, f.anchored, 'appointment'),
            // a grant past its term takes nothing away
            lapsed: yield* take(lapsedPeer, f.anchored, 'appointment'),
            // one whose term has not begun will, so it asks like one in force
            pending: yield* take(pendingPeer, f.anchored, 'appointment'),
            pendingLive: yield* live(pendingPeer),
            // the owner closing its own record asks nothing of the actor
            closing: yield* take(peer, f.anchored, 'record-closing'),
            closed: yield* live(peer),
            // and once withdrawn there is nothing left to refuse
            offeredWithdrawn: yield* offered(f.anchored, [peer]),
            // and already withdrawn, nothing falls
            again: yield* take(peer, f.principal, 'appointment'),
            // only what is confined to the object the owner names
            misnamed: yield* take(elsewhere, f.principal, 'record-closing'),
            unconfined: yield* take(general, f.principal, 'record-closing'),
            generalLive: yield* live(general),
            // the administrator appoints everything, so takes anything back
            canonical: yield* take(elsewhere, f.principal, 'appointment', otherBatch),
            recordedBy: one<{ revokedBy: string | null }>(
              yield* runSql(sql`
                select revoked_by as "revokedBy" from role_grants
                where tenant_id = ${f.tenant} and id = ${appointable}`),
            ).revokedBy,
            actor: f.anchored.userId,
          }
        }),
      )
      const answer = ok(exit)
      // offered where the revocation would take it, and nowhere else
      expect(answer.offeredToAnchored).toEqual(['appointable', 'lapsedPeer'])
      expect(answer.offeredToCanonical).toEqual([
        'appointable',
        'peer',
        'lapsedPeer',
        'pendingPeer',
      ])
      expect(answer.refused).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect((answer.refused as { reason: string }).reason).toContain('GRANT_RULE_REFUSED')
      expect(answer.stillThere).toBe(true)
      expect(answer.appointable).toBe(true)
      expect(answer.lapsed).toBe(true)
      expect(answer.pending).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect((answer.pending as { reason: string }).reason).toContain('GRANT_RULE_REFUSED')
      expect(answer.pendingLive).toBe(true)
      expect(answer.closing).toBe(true)
      expect(answer.closed).toBe(false)
      expect(answer.offeredWithdrawn).toEqual(['peer'])
      expect(answer.again).toBe(false)
      expect(answer.misnamed).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(answer.unconfined).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(answer.generalLive).toBe(true)
      expect(answer.canonical).toBe(true)
      // the withdrawal names whoever took it back
      expect(answer.recordedBy).toBe(answer.actor)
    } finally {
      await db.dispose()
    }
  })

  it('names the object a confined grant is confined to, and will not revoke it here', async () => {
    const db = await createTestContext('effect-grant-confined')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          // a grant made through some object's owner - a round staffing a
          // reviewer, say - which is what a resource-confined row records
          const confined = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage,
                                       resource_namespace, resource_type, resource_id, valid_until)
              values (${f.tenant}, ${f.anchored.userId}, ${f.plainRole}, ${f.child}, 'self',
                      'assessment', 'batch', '11111111-1111-4111-8111-111111111111',
                      now() + interval '7 days')
              returning id`),
          ).id
          const listed = yield* access.grants.list(
            f.tenant,
            { userId: f.anchored.userId },
            yield* access.grantScopeFor(f.principal),
          )
          const row = listed.find((grant) => grant.id === confined)
          const keeps = (tenantId: string) => rbac.assertTenantKeepsAdministrator(tenantId)
          const refused = tagOf(
            yield* Effect.result(access.grants.revoke(f.tenant, confined, f.principal, keeps)),
          )
          const still = one<{ revoked: boolean }>(
            yield* runSql(sql`
              select revoked_at is not null as revoked from role_grants
              where tenant_id = ${f.tenant} and id = ${confined}`),
          ).revoked
          return {
            resource:
              row === undefined ? null : [row.resourceNamespace, row.resourceType, row.resourceId],
            hasWindow: row?.validUntil != null,
            refused,
            still,
          }
        }),
      )
      const answer = ok(exit)
      // the screen learns the kind of object, so whoever owns that kind can
      // explain the grant; and the general road refuses to take it back,
      // because the owner keeps its own record of having accepted it
      expect(answer.resource).toEqual([
        'assessment',
        'batch',
        '11111111-1111-4111-8111-111111111111',
      ])
      expect(answer.hasWindow).toBe(true)
      expect(answer.refused).toBe('GRANT_RESOURCE_BOUND')
      expect(answer.still).toBe(false)
    } finally {
      await db.dispose()
    }
  })

  // A withdrawn grant stops authorizing the moment it is withdrawn, and used
  // to go on obstructing everything administration asks about grants: the
  // person could not be retyped, the office could not be deleted, and the
  // grants screen still offered the dead row as manageable.
  it('stops counting a withdrawn grant wherever grants are administered', async () => {
    const db = await createTestContext('effect-grant-withdrawn')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const guest = one<{ id: string }>(
            yield* runSql(sql`
              insert into user_types (tenant_id, code, name, placement_mode)
              values (${f.tenant}, 'guest', 'Guest', 'unrestricted') returning id`),
          ).id
          const tree = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('org.tree.read', 'org', 'read', 'org-node')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          // an office only staff may hold, given for one batch and then
          // unstaffed: the one path in the product that soft-revokes
          const office = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                 eligibility_mode, anchor_mode)
              values (${f.tenant}, 'batch-reviewer', 'Batch reviewer', 'org', 'active',
                      'explicit', 'allow-list', 'unrestricted')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${office}, ${tree})`)
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            values (${f.tenant}, ${office}, ${staff})`)
          const assignment = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage,
                                       resource_namespace, resource_type, resource_id)
              values (${f.tenant}, ${f.anchored.userId}, ${office}, ${f.root}, 'self',
                      'assessment', 'batch', ${f.child})
              returning id`),
          ).id
          // Before it is withdrawn: the screen that administers authority
          // has to say this one is tied to a single object. Listed beside
          // organizational authority with no word for it, and carrying the
          // same revoke press, it reads as something it is not - and every
          // general question about what this person may do leaves it out.
          const whileStanding = yield* access.grants.list(
            f.tenant,
            { userId: f.anchored.userId },
            yield* access.grantScopeFor(f.principal),
          )
          const confined = whileStanding.find((row) => row.id === assignment)
          const blockingBefore = yield* rbac.grantsBlockingUserType(
            f.tenant,
            f.anchored.userId,
            guest,
          )
          yield* rbac.revokeAssignments({
            tenantId: f.tenant,
            assignmentIds: [assignment],
            resource: { namespace: 'assessment', type: 'batch', id: f.child },
            actor: f.principal,
            authority: 'appointment',
          })
          const listed = yield* access.grants.list(
            f.tenant,
            { userId: f.anchored.userId },
            yield* access.grantScopeFor(f.principal),
          )
          const projected = yield* access.roles.get(f.tenant, office, f.principal)
          const holdings = yield* rbac.listUserRoles(f.tenant, f.anchored.userId, {
            tenantWide: true,
            anchors: [],
          })
          return {
            confinedScoped: confined?.scoped ?? null,
            othersScoped: whileStanding
              .filter((row) => row.id !== assignment)
              .map((row) => row.scoped),
            blockingBefore,
            blockingAfter: yield* rbac.grantsBlockingUserType(f.tenant, f.anchored.userId, guest),
            listedIds: listed.map((row) => row.id),
            holdingIds: holdings.map((row) => row.grantId),
            assignment,
            grantCount: projected.role.grantCount,
            everGranted: projected.role.everGranted,
            // the office has no holders left, but it has been held: its
            // withdrawn grant is the record of that, and deleting the role
            // would take the record's name with it
            removal: tagOf(
              yield* Effect.result(
                access.roles.remove(f.tenant, office, projected.role.version, f.principal),
              ),
            ),
            // and the withdrawn grant still says which office it was
            recorded: one<{ name: string | null }>(
              yield* runSql(sql`
                select r.name from role_grants g
                left join roles r on r.tenant_id = g.tenant_id and r.id = g.role_id
                where g.tenant_id = ${f.tenant} and g.id = ${assignment}`),
            ).name,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.confinedScoped).toBe(true)
      // and nothing else is marked, so the flag says something
      expect(answer.othersScoped).not.toContain(true)
      // one fewer grant obstructs the retype: the withdrawn one
      expect(answer.blockingAfter).toBe(answer.blockingBefore - 1)
      expect(answer.listedIds).not.toContain(answer.assignment)
      // the screen and the user's own roles panel now say the same thing
      expect(answer.listedIds).toEqual(answer.holdingIds)
      expect(answer.grantCount).toBe(0)
      expect(answer.everGranted).toBe(true)
      expect(answer.removal).toBe('ROLE_HAS_GRANT_HISTORY')
      expect(answer.recorded).toBe('Batch reviewer')
    } finally {
      await db.dispose()
    }
  })

  it('shows the grant screens to somebody who may manage grants without the read code', async () => {
    const db = await createTestContext('effect-ui-manage-implies-read')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const authorizer = yield* UiAuthorizer
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const manage = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.grant.manage', 'rbac', 'manage', 'org-node')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          // a personnel office carrying only grant administration
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${f.plainRole}, ${manage})`)
          const held = yield* authorizer.permissionsFor(f.anchored)
          return {
            manage: held.has('iam.grant.manage'),
            read: held.has('iam.grant.read'),
            tenantRead: held.has('iam.tenant-grant.read'),
          }
        }),
      )
      // the grant reads already let manage see what it administers; the
      // screen they are read on is shown on the same terms, and nothing more
      expect(ok(exit)).toEqual({ manage: true, read: true, tenantRead: false })
    } finally {
      await db.dispose()
    }
  })
})
