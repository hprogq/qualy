import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { FormulaLibrary } from '../src/server/library.ts'
import { FormulaTemplateLibrary } from '../src/server/template-library.ts'
import { ok, publishedFormula, run } from './support/library.ts'
import { one, seedFormulaFixture } from './support/stack.ts'

// Offering a published version to an audience.
//
// Sharing is an authoring act on something the caller wrote, so ownership is
// the gate and somebody else's function reads as absent. What is NOT a gate
// is archival: a function its author archived stops being offered for new
// configuration, and taking back the audience its versions already carry is
// exactly the act that must still work - refusing it would leave an author
// unable to stop distributing something.
//
// Widening needs the permission where it widens TO. Narrowing never does:
// revoking somebody's sharing permission must not strand them unable to take
// back what they already offered.

/** the permission to share, granted to this person at one unit and under it */
const grantShareAt = ({ tenantId, userId }: Principal, orgNodeId: string) =>
  Effect.gen(function* () {
    const roleId = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${tenantId}, 'sharer', 'Sharer', 'org', 'active', 'allow-list') returning id`),
    ).id
    yield* runSql(sql`
      insert into role_permissions (tenant_id, role_id, permission_id)
      select ${tenantId}, ${roleId}, id from permissions where code = 'assessment.formula.share'`)
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${tenantId}, ${userId}, ${roleId}, ${orgNodeId}, 'subtree')`)
    return roleId
  })

describe.runIf(postgresAvailable)('offering a published version', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-version-sharing')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  /** a published formula of A's, and its audience the way A works on it */
  const world = Effect.fnUntraced(function* (slug: string) {
    const f = yield* seedFormulaFixture(slug)
    const templates = yield* FormulaTemplateLibrary
    const as = f.principal(f.authorA)
    const published = yield* publishedFormula(as, '我的公式')
    const read = (by = as, versionNo = 1) =>
      templates.getSharing(f.t, published.functionId, versionNo, by)
    const replace = (expectedToken: string, orgNodeIds: readonly string[]) =>
      templates.replaceSharing(
        f.t,
        published.functionId,
        1,
        { expectedToken, orgNodeIds: [...orgNodeIds] },
        as,
      )
    return { f, as, ...published, read, replace, empty: (yield* read()).token }
  })

  const nodesOf = ({ scopes }: { readonly scopes: readonly { readonly orgNodeId: string }[] }) =>
    scopes.map(({ orgNodeId }) => orgNodeId)

  it('offers what the author wrote, where the author may offer it', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, as, read, replace, empty } = yield* world('share-basic')
          yield* grantShareAt(as, f.collegeA)
          const offered = yield* replace(empty, [f.collegeA])
          return {
            collegeA: f.collegeA,
            empty,
            offered,
            // somebody else's function is absent, not forbidden
            theirs: (yield* Effect.flip(read(f.principal(f.authorB))))._tag,
            noSuchVersion: (yield* Effect.flip(read(as, 9)))._tag,
          }
        }),
      ),
    )
    expect(nodesOf(outcome.offered)).toEqual([outcome.collegeA])
    // the token is what the audience looked like, so it moved with it
    expect(outcome.offered.token).not.toBe(outcome.empty)
    expect(outcome.theirs).toBe('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND')
    expect(outcome.noSuchVersion).toBe('ASSESSMENT_FORMULA_VERSION_NOT_FOUND')
  })

  it('needs the permission to widen, and never to narrow', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, as, replace, empty } = yield* world('share-authz')
          const refused = yield* Effect.flip(replace(empty, [f.collegeA]))
          const roleId = yield* grantShareAt(as, f.collegeA)
          const offered = yield* replace(empty, [f.collegeA])
          // once it is taken away again, taking the offer back still works
          yield* runSql(sql`delete from role_grants where role_id = ${roleId}`)
          return {
            refused: refused._tag,
            offered: nodesOf(offered).length,
            narrowed: nodesOf(yield* replace(offered.token, [])),
          }
        }),
      ),
    )
    expect(outcome).toEqual({ refused: 'ACCESS_DENIED', offered: 1, narrowed: [] })
  })

  it('reads a unit that is not there as a bad request, not as a refusal', async () => {
    // `canAt` answers false for a node that does not exist, so asking it
    // first would report every typo and every other tenant's id as a
    // permission problem. What is wrong is that the request names something
    // that is not there.
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, as, replace, empty } = yield* world('share-nodes')
          yield* grantShareAt(as, f.root)
          const absent = yield* Effect.flip(
            replace(empty, ['01920000-0000-7000-8000-00000000ffff']),
          )
          // a unit already inside another says nothing the union does not
          const nested = yield* Effect.flip(replace(empty, [f.root, f.collegeA]))
          // but REPLACING an ancestor with one of its descendants leaves
          // nothing overlapping and must go through
          const whole = yield* replace(empty, [f.root])
          return {
            refused: [absent._tag, nested._tag],
            narrower: nodesOf(yield* replace(whole.token, [f.collegeA])),
            collegeA: f.collegeA,
            // in the names the units had, for whoever reads the trail
            said: (yield* runSql<{ changes: readonly object[] }>(sql`
              select e.details->'changes' as changes from audit_events e
               where e.tenant_id = ${f.t} and e.action_code = 'assessment.formula.sharing.change'
               order by e.occurred_at desc, e.id desc limit 1`)).rows[0]!.changes,
            names: Object.fromEntries(
              (yield* runSql<{ id: string; name: string }>(
                sql`select id, name from org_nodes where tenant_id = ${f.t}`,
              )).rows.map(({ id, name }) => [id, name]),
            ),
            root: f.root,
          }
        }),
      ),
    )
    expect(outcome.refused).toEqual(['BAD_REQUEST', 'BAD_REQUEST'])
    expect(outcome.narrower).toEqual([outcome.collegeA])
    expect(outcome.said).toEqual([
      { field: 'added', from: null, to: outcome.names[outcome.collegeA] },
      { field: 'removed', from: null, to: outcome.names[outcome.root] },
    ])
  })

  it('refuses an audience that moved, and leaves untouched offers alone', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, as, versionId, replace, empty } = yield* world('share-cas')
          yield* grantShareAt(as, f.root)
          const first = yield* replace(empty, [f.collegeA])
          /** when it was offered, and how often a decision about offers was recorded */
          const recorded = runSql<{ shared_at: string; decisions: number }>(sql`
            select shared_at::text,
                   (select count(*)::int from audit_events
                     where tenant_id = ${f.t}
                       and action_code = 'assessment.formula.sharing.change') as decisions
              from assessment_formula_share_scopes where version_id = ${versionId}`).pipe(
            Effect.map(({ rows }) => rows),
          )
          const before = yield* recorded
          return {
            // a second screen still holding the older reading
            stale: (yield* Effect.flip(replace(empty, [f.root])))._tag,
            // asking for exactly what is already there decides nothing
            same: yield* replace(first.token, [f.collegeA]),
            first,
            before,
            after: yield* recorded,
          }
        }),
      ),
    )
    expect(outcome.stale).toBe('ASSESSMENT_FORMULA_SHARING_CONFLICT')
    expect(outcome.same).toEqual(outcome.first)
    // the row nobody decided about keeps the instant it was offered at, and
    // a decision nobody made is not recorded as one
    expect(outcome.after).toEqual(outcome.before)
    expect(outcome.before).toMatchObject([{ decisions: 1 }])
  })

  it('lets an archived function stop distributing what it published', async () => {
    // archival hides a function from new configuration; it must not take
    // away the one act that stops an audience from growing
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, as, functionId, read, replace, empty } = yield* world('share-archived')
          const library = yield* FormulaLibrary
          yield* grantShareAt(as, f.root)
          yield* replace(empty, [f.collegeA])
          yield* library.setStatus(functionId, 'archived', as)
          const offered = yield* read()
          // widening still works too, because archival is not the gate:
          // the college gives way to the whole tenant above it
          const widened = yield* replace(offered.token, [f.root])
          return {
            f,
            offered: nodesOf(offered),
            widened: nodesOf(widened),
            withdrawn: nodesOf(yield* replace(widened.token, [])),
          }
        }),
      ),
    )
    expect(outcome).toMatchObject({
      offered: [outcome.f.collegeA],
      widened: [outcome.f.root],
      withdrawn: [],
    })
  })
})
