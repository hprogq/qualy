import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { AccessReading } from '@qualy/rbac-contract/reading'
import { ok, run, seed } from './support/rbac.ts'

// What a neighbour may tell of roles and who holds them: as the pages have it,
// and refused to whoever those are refused to.

describe.runIf(postgresAvailable)('roles and their holders, told by a neighbour', () => {
  it('are told of a unit and of what is below it, and why somebody may do something', async () => {
    const db = await createTestContext('effect-rbac-reading')
    try {
      const seen = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* seed()
            const access = yield* AccessReading
            const give = (user: string, unit: string, more = sql``, values = sql``) =>
              runSql(sql`
                insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage ${more})
                values (${f.tenant}, ${user}, ${f.plainRole}, ${unit}, 'subtree' ${values})`)
            yield* give(f.user, f.child)
            yield* give(f.plainUser, f.child)
            const page = { page: 1, pageSize: 20 }
            return {
              f,
              duties: yield* access.duties(f.principal, f.root),
              below: yield* access.dutiesBelow(f.principal, f.root),
              nothingBelow: yield* access.dutiesBelow(f.principal, f.child),
              under: yield* access.holders(f.principal, { unitId: f.root }, page),
              atChild: yield* access.holders(f.principal, { unitId: f.child }, page),
              roles: yield* access.roles(f.principal),
              why: yield* access.explain(f.principal, f.plainUser),
              whyAtChild: yield* access.explain(f.principal, f.plainUser, f.child),
              nobody: yield* access.explain(f.principal, f.child),
              // an ordinary role opens none of the pages of roles
              refused: [
                yield* Effect.flip(access.duties(f.anchored, f.root)),
                yield* Effect.flip(access.dutiesBelow(f.anchored, f.root)),
                yield* Effect.flip(access.roles(f.anchored)),
                yield* Effect.flip(access.explain(f.anchored, f.user)),
              ].map(({ _tag }) => _tag),
              none: yield* access.holders(f.anchored, { unitId: f.root }, page),
            }
          }),
        ),
      )
      const { f } = seen
      expect(seen.duties).toContainEqual({
        role: { id: f.plainRole, name: 'Local' },
        unit: 'Root',
        holders: ['Grace'],
        total: 1,
      })
      expect(seen.below).toEqual([
        { role: { id: f.plainRole, name: 'Local' }, people: 2, units: 1 },
      ])
      expect(seen.nothingBelow).toEqual([])
      // the administrator's is held for the whole institution, and at no unit
      expect(
        seen.under.items
          .map(({ person, unit }) => `${person.name} ${String(unit?.name)}`)
          .toSorted(),
      ).toEqual(['Ada Child', 'Grace Child', 'Grace Root'])
      expect(seen.atChild.total).toBe(2)
      expect(seen.roles.find(({ name }) => name === 'Local')).toMatchObject({
        people: 2,
        disabled: false,
        permissions: [{ group: null }],
      })
      expect(seen.why).toMatchObject([
        {
          code: 'org.tree.manage',
          from: expect.arrayContaining([
            { role: 'Local', unit: { id: f.root, name: 'Root' }, below: false },
            { role: 'Local', unit: { id: f.child, name: 'Child' }, below: true },
          ]),
        },
      ])
      // what holds at the unit above alone does not reach this one
      expect(seen.whyAtChild?.[0]?.from).toHaveLength(1)
      expect(seen.nobody).toBeNull()
      expect(seen.refused).toEqual(Array.from({ length: 4 }, () => 'ACCESS_DENIED'))
      expect(seen.none.total).toBe(0)
    } finally {
      await db.dispose()
    }
  })
})
