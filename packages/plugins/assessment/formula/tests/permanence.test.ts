import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, pgCode, postgresAvailable } from '@qualy/plugin-database/testkit'
import { ok, publishedFormula, run } from './support/library.ts'
import { seedFormulaFixture } from './support/stack.ts'

// A published version is a permanent execution fact. The database itself
// holds the line: neither its parent function nor the revision it was
// published from can be deleted while it stands (23001, restrict), archiving
// the function flips one column and the version row does not move - and a
// tenant's whole lifecycle still cascades, because restrict judges the
// statement's final state, where the versions were already removed through
// their own tenant edge. The same diamond is probed and CI-held in org's
// schema suite; this one keeps the promise pinned to THESE tables.

describe.runIf(postgresAvailable)('formula version permanence', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-permanence')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  const world = async (slug: string) =>
    ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture(slug)
          const published = yield* publishedFormula(f.principal(f.admin), 'Kept')
          return { tenantId: f.t, ...published }
        }),
      ),
    )

  const standing = (w: Awaited<ReturnType<typeof world>>) =>
    db.row<Record<string, number>>(
      `select
         (select count(*)::int from assessment_formula_functions where tenant_id = $1) as functions,
         (select count(*)::int from assessment_formula_versions where tenant_id = $1) as versions,
         (select count(*)::int from assessment_formula_draft_revisions where tenant_id = $1)
           as revisions`,
      [w.tenantId],
    )

  it('refuses to delete a function, or what was published, while a version stands', async () => {
    const w = await world('perm-keep')
    for (const [statement, id] of [
      ['delete from assessment_formula_functions where id = $1', w.functionId],
      [
        'delete from assessment_formula_draft_revisions where function_id = $1 and revision_no = 2',
        w.functionId,
      ],
    ] as const) {
      expect(await pgCode(db.query(statement, [id])), statement).toBe('23001')
    }
    expect(await standing(w)).toEqual({ functions: 1, versions: 1, revisions: 2 })
  })

  it('leaves the version as it is when its function is archived', async () => {
    const w = await world('perm-archive')
    const version = () =>
      db.row(`select to_jsonb(v) as v from assessment_formula_versions v where id = $1`, [
        w.versionId,
      ])
    const before = await version()
    await db.query(`update assessment_formula_functions set archived_at = now() where id = $1`, [
      w.functionId,
    ])
    expect(await version()).toEqual(before)
  })

  it('still lets a whole tenant leave, versions and all', async () => {
    const w = await world('perm-tenant')
    await db.query(`delete from tenants where id = $1`, [w.tenantId])
    expect(await standing(w)).toEqual({ functions: 0, versions: 0, revisions: 0 })
  })
})
