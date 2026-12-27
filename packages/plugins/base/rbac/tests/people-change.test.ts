import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import type { PeopleChange } from '@qualy/auth-contract/changes'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { render } from '@qualy/text'
import { rolesInChange } from '../src/server/people-usage.ts'
import { ok, run, seed } from './support/rbac.ts'

// What becomes of the roles of people who are changed, said before they are.

const EN = { locale: 'en-US' } as const

describe.runIf(postgresAvailable)('the roles of people who are changed', () => {
  it('are told for each kind of change, and only the ones it reaches', async () => {
    const db = await createTestContext('rbac-people-change')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          // a second role of the same person, at a unit that is not their own
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${f.anchored.userId}, ${f.plainRole}, ${f.child}, 'self')`)
          const report = yield* rolesInChange.bind
          const said = (change: PeopleChange, userIds: readonly string[]) =>
            report({ tenantId: f.tenant, actor: f.principal, userIds, change }).pipe(
              Effect.map((effects) =>
                effects.map(({ label, says }) => [render(label, EN), render(says, EN)]),
              ),
            )
          const both = [f.user, f.anchored.userId]
          const move = { kind: 'move', unitId: f.child } as const
          const type = { kind: 'type', userTypeId: f.userType, unitId: null } as const
          return {
            // the administrator holds one of no unit, which a move does not touch
            kept: yield* said({ ...move, dropRoles: false }, both),
            dropped: yield* said({ ...move, dropRoles: true }, both),
            // whoever carries everything is of every type
            unfit: yield* said({ ...type, dropRoles: true }, both),
            sleep: yield* said({ kind: 'status', status: 'disabled' }, both),
            wake: yield* said({ kind: 'status', status: 'active' }, [f.anchored.userId]),
            end: yield* said({ kind: 'delete' }, [f.user]),
            nobody: yield* said({ kind: 'delete' }, ['00000000-0000-7000-8000-000000000000']),
          }
        }),
      )
      expect(ok(exit)).toEqual({
        kept: [['Roles', '1 role stays at the unit they leave']],
        dropped: [['Roles', '1 role at the unit they leave is taken back']],
        unfit: [['Roles', '2 roles the new type cannot hold are taken back']],
        sleep: [['Roles', '3 roles have no effect until enabled again']],
        wake: [['Roles', '2 roles take effect again']],
        end: [['Roles', '1 role is taken back']],
        nobody: [],
      })
    } finally {
      await db.dispose()
    }
  })
})
