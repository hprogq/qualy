import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Rbac } from '@qualy/rbac-contract/effect'
import { ok, run, seed } from './support/rbac.ts'

// How many people something is open to, for a page that says so and names
// nobody: the same people a check of the permission lets in.

describe.runIf(postgresAvailable)('how many people a permission lets in', () => {
  it('counts each of them once, and under every role it comes to them from', async () => {
    const db = await createTestContext('effect-rbac-people-with')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const person = (name: string, enabled = true) =>
            runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, enabled)
              values (${f.tenant}, ${name}, ${f.userType}, ${f.root}, ${enabled}) returning id`).pipe(
              Effect.map((result) => one<{ id: string }>(result).id),
            )
          const second = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
              values (${f.tenant}, 'second', 'Second', 'org', 'active', 'explicit', 'allow-list')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.tenant}, ${second}, id from permissions where code = 'org.tree.manage'`)
          const give = (user: string, role: string, more = sql``, values = sql``) =>
            runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage ${more})
              values (${f.tenant}, ${user}, ${role}, ${f.root}, 'self' ${values})`)
          // both roles, one of them at two units
          const both = yield* person('Both')
          yield* give(both, second)
          yield* give(both, f.plainRole)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${both}, ${f.plainRole}, ${f.child}, 'self')`)
          // nobody it lets in: out of service, past its term, or for one thing alone
          yield* give(yield* person('Away', false), second)
          yield* give(
            yield* person('Past'),
            second,
            sql`, valid_from, valid_until`,
            sql`, now() - interval '2 days', now() - interval '1 day'`,
          )
          yield* give(
            yield* person('Scoped'),
            second,
            sql`, resource_namespace, resource_type, resource_id`,
            sql`, 'assessment', 'batch', ${f.child}`,
          )
          return yield* rbac.countPeopleWith(f.tenant, [
            'org.tree.manage',
            'iam.user.read',
            'nobody.serves.this',
          ])
        }),
      )
      const told = ok(exit)
      const names = (code: string) =>
        told.get(code)!.roles.map(({ name, people }) => [name, people])
      // Ada by her administrator's role, Grace, and whoever has both
      expect(told.get('org.tree.manage')!.people).toBe(3)
      expect(names('org.tree.manage')).toEqual([
        ['Local', 2],
        ['Admin', 1],
        ['Second', 1],
      ])
      // one of the whole tenant only comes from a role of the whole tenant
      expect([told.get('iam.user.read')!.people, names('iam.user.read')]).toEqual([
        1,
        [['Admin', 1]],
      ])
      expect(told.get('nobody.serves.this')).toEqual({ people: 0, roles: [] })
    } finally {
      await db.dispose()
    }
  })
})
