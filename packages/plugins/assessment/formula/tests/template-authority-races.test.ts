import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Access } from '@qualy/plugin-rbac/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { FormulaLibrary } from '../src/server/library.ts'
import { FormulaTemplateLibrary, sharingToken } from '../src/server/template-library.ts'
import { offer, ok, publishedFormula, refusalOf, run } from './support/library.ts'
import { lockTenant, queuedBehind } from './support/locks.ts'
import { one, seedFormulaFixture } from './support/stack.ts'

type Fixture = Effect.Success<ReturnType<typeof seedFormulaFixture>>

/** the role grants of this person's, which there is one of */
const grantOf = (f: Fixture, userId: string) =>
  runSql(sql`
    select id from role_grants where tenant_id = ${f.t} and user_id = ${userId}`).pipe(
    Effect.map((result) => one<{ id: string }>(result).id),
  )

const revokeGrant = (f: Fixture, grantId: string) =>
  Effect.gen(function* () {
    const access = yield* Access
    const rbac = yield* Rbac
    yield* access.grants.revoke(f.t, grantId, f.principal(f.admin), (tenantId) =>
      rbac.assertTenantKeepsAdministrator(tenantId),
    )
  })

// The tenant lock is the one role and placement writers take. Holding the
// version too makes an implementation that decided on an earlier snapshot
// queue as well, while the right one queues earlier, on the tenant.
const lockBoth = (tenantId: string, versionId: string) =>
  lockTenant(tenantId).pipe(
    Effect.andThen(
      runSql(sql`
        select id from assessment_formula_versions where id = ${versionId} for update`),
    ),
  )

describe.runIf(postgresAvailable)('template authority under write locks', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-template-authority-races')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  /** a version of A's, offered to the college A and B stand in */
  const shared = (slug: string) =>
    run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seedFormulaFixture(slug)
        const author = f.principal(f.authorA)
        const published = yield* publishedFormula(author, 'Shared source')
        yield* offer(author, published.versionId, f.collegeA)
        return { f, published }
      }),
    ).then(ok)

  const audienceOf = async (versionId: string) =>
    (
      await db.query(
        `select org_node_id from assessment_formula_share_scopes where version_id = $1`,
        [versionId],
      )
    ).rows

  it.each(['authoring', 'placement'] as const)(
    'refuses a queued copy after the reader loses its %s authority',
    async (change) => {
      const { f, published } = await shared(`template-copy-${change}-race`)
      const copied = await queuedBehind(
        db,
        lockBoth(f.t, published.versionId),
        change === 'authoring'
          ? Effect.flatMap(grantOf(f, f.authorB), (grantId) => revokeGrant(f, grantId))
          : // Iam.users.setPlacement makes this change under the same tenant lock.
            // The destination is outside the college audience but authoring remains.
            runSql(sql`update users set primary_org_node_id = ${f.root}
              where tenant_id = ${f.t} and id = ${f.authorB}`),
        Effect.gen(function* () {
          const library = yield* FormulaLibrary
          const templates = yield* FormulaTemplateLibrary
          const as = f.principal(f.authorB)
          // Keep the handler's initial gate; the service must recheck after waiting.
          yield* library.requireAuthor(as)
          return yield* templates.copyTemplate(f.t, published.versionId, as, {
            name: 'Queued copy',
          })
        }),
      )
      expect(refusalOf(copied)?._tag).toBe(
        change === 'authoring' ? 'ACCESS_DENIED' : 'ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND',
      )
      expect(
        await db.row(
          `select count(*)::int as n from assessment_formula_functions
            where tenant_id = $1 and created_by = $2`,
          [f.t, f.authorB],
        ),
      ).toEqual({ n: 0 })
    },
  )

  it('refuses a queued withdrawal after authoring is revoked', async () => {
    const { f, published } = await shared('template-withdraw-author-race')
    const withdrawn = await queuedBehind(
      db,
      lockBoth(f.t, published.versionId),
      Effect.flatMap(grantOf(f, f.authorA), (grantId) => revokeGrant(f, grantId)),
      Effect.gen(function* () {
        const library = yield* FormulaLibrary
        const templates = yield* FormulaTemplateLibrary
        const as = f.principal(f.authorA)
        yield* library.requireAuthor(as)
        return yield* templates.replaceSharing(
          f.t,
          published.functionId,
          1,
          { expectedToken: sharingToken([f.collegeA]), orgNodeIds: [] },
          as,
        )
      }),
    )
    expect(refusalOf(withdrawn)?._tag).toBe('ACCESS_DENIED')
    expect(await audienceOf(published.versionId)).toEqual([{ org_node_id: f.collegeA }])
  })

  it('does not widen with a sharing grant revoked after the permission read', async () => {
    const { f, published, grantId } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('template-widen-share-race')
          const published = yield* publishedFormula(f.principal(f.authorA), 'Shared source')
          const roleId = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
              values (${f.t}, 'sharer', 'Sharer', 'org', 'active', 'allow-list') returning id`),
          ).id
          yield* runSql(sql`insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${roleId}, id from permissions
             where code = 'assessment.formula.share'`)
          const grantId = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.t}, ${f.authorA}, ${roleId}, ${f.collegeA}, 'subtree') returning id`),
          ).id
          return { f, published, grantId }
        }),
      ),
    )
    // With only the tenant blocked, a writer that asks for the permission
    // first passes, and then queues on its INSERT's foreign key. The right one
    // waits before it asks.
    const widened = await queuedBehind(
      db,
      lockTenant(f.t),
      revokeGrant(f, grantId),
      Effect.gen(function* () {
        const library = yield* FormulaLibrary
        const templates = yield* FormulaTemplateLibrary
        const as = f.principal(f.authorA)
        yield* library.requireAuthor(as)
        return yield* templates.replaceSharing(
          f.t,
          published.functionId,
          1,
          { expectedToken: sharingToken([]), orgNodeIds: [f.collegeA] },
          as,
        )
      }),
    )
    expect(refusalOf(widened)?._tag).toBe('ACCESS_DENIED')
    expect(await audienceOf(published.versionId)).toEqual([])
  })
})
