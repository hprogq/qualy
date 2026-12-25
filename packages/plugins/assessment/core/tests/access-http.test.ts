import { createServer } from 'node:http'
import { inspect } from 'node:util'
import { Effect, Exit, Layer, Scope } from 'effect'
import { HttpRouter } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { NodeHttpServer } from '@effect/platform-node'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Api } from '@qualy/api-kit/local'
import { assembledLayer } from '@qualy/api-kit/assembled'
import { schemaRefusals } from '@qualy/api-kit/schema-refusal'
import { sessionCookieName } from '@qualy/auth-contract/session'
import {
  layer as sessionLayer,
  presenceLayer,
  viewerLayer,
} from '@qualy/plugin-auth/server/session'
import { AuthConfig } from '@qualy/plugin-auth/server/sign-in'
import { hashSessionToken } from '../../../base/auth/src/session.ts'
import { assessmentApiGroup } from '../src/api.ts'
import { Assessment } from '../src/server/index.ts'
import { assessmentApiHandlers } from '../src/server/http/index.ts'
import { AssessmentLive } from '../src/live/service.ts'
import { ok, one, run, seed, stack } from './support/round.ts'

// The staff list over the wire, the way the page asks for it: the address's
// page, size and filters decoded from the query string, the answer's
// counts, and a filter the contract does not know refused in the one shape
// every refusal under the api has. The service suite cannot see any of
// that - it is handed typed values the handler already made.

const port = 3261
const base = `http://127.0.0.1:${port}`
const slug = 'access-http'
const token = 'access-http-token'

let scope: Scope.Scope
let db: Awaited<ReturnType<typeof createTestContext>>
let batchId = ''
let roleIds: readonly string[] = []

beforeAll(async () => {
  if (!postgresAvailable) return
  db = await createTestContext('access-http', { migrations: 'apply' })
  const services = stack(db.url)
  // the round's live stream, which its event endpoint reads; nothing here
  // listens to it, but the api is served with it as the host serves it
  const live = AssessmentLive.layer.pipe(Layer.provide(assembledLayer), Layer.provide(services))
  const authConfig = Layer.succeed(
    AuthConfig,
    AuthConfig.of({
      defaultTenantSlug: slug,
      sessionTtlSeconds: 3600,
      secureCookies: false,
      sessionCookieName: 'qualy_session',
    }),
  )
  const serving = HttpRouter.serve(
    Layer.mergeAll(
      HttpApiBuilder.layer(Api.local(assessmentApiGroup)).pipe(
        Layer.provide(
          assessmentApiHandlers.pipe(
            Layer.provide(services),
            Layer.provide(
              Layer.mergeAll(sessionLayer, viewerLayer, presenceLayer).pipe(
                Layer.provide(Layer.mergeAll(services, authConfig)),
              ),
            ),
          ),
        ),
      ),
      // mounted as the host mounts it, so a query the contract will not
      // read is refused the way production refuses it
      schemaRefusals,
    ),
  ).pipe(
    Layer.provide(NodeHttpServer.layer(createServer, { port })),
    Layer.provide(services),
    Layer.provide(live),
    // what the batch's live channel asks per connection
    Layer.provide(presenceLayer.pipe(Layer.provide(Layer.mergeAll(services, authConfig)))),
  )
  scope = await Effect.runPromise(Scope.make())
  await Effect.runPromise(Layer.buildWithScope(serving, scope))

  const seeded = ok(
    await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed(slug)
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.t,
          {
            name: 'Over the wire',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal(f.admin),
        )
        // the administrator's session, through the door it came in by
        const door = one<{ id: string }>(
          yield* runSql(sql`
            insert into auth_providers (tenant_id, code, type, name, is_system)
            values (${f.t}, 'local', 'local', 'Local', true) returning id`),
        ).id
        yield* runSql(sql`
          insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
          values (${f.t}, ${f.admin}, ${door}, ${hashSessionToken(token)},
                  now() + interval '1 day')`)
        const roles = (yield* runSql(sql`
          select id from roles where tenant_id = ${f.t} order by name`)) as unknown as {
          rows: { id: string }[]
        }
        return { batchId: batch.id, roleIds: roles.rows.map((row) => row.id) }
      }),
    ),
  )
  batchId = seeded.batchId
  roleIds = seeded.roleIds
}, 120_000)

afterAll(async () => {
  if (!postgresAvailable) return
  await Effect.runPromise(Scope.close(scope as Scope.Closeable, Exit.void))
  await db.dispose()
})

const get = async (path: string) => {
  const response = await fetch(`${base}${path}`, {
    headers: { cookie: `${sessionCookieName}=${token}` },
  })
  const text = await response.text()
  let body: unknown = text
  try {
    body = JSON.parse(text)
  } catch {
    // whatever came back is what the assertion sees
  }
  return { status: response.status, body }
}

interface StaffPage {
  items: { person: { userId: string }; marks: Record<string, string> }[]
  total: number
  page: number
  counts: { roles: { id: string; many: number }[]; codes: Record<string, number> }
}

describe.runIf(postgresAvailable)('the staff list over http', () => {
  const people = (query: string) => get(`/api/assessment/batches/${batchId}/access/people?${query}`)

  it('reads the page, the size and the filters from the address and counts across pages', async () => {
    const second = await people('page=2&limit=1')
    expect(second.status, inspect(second.body)).toBe(200)
    expect(second.body).toMatchObject({ total: 3, page: 2 })
    expect((second.body as StaffPage).items).toHaveLength(1)
    // what there is to narrow by is counted over everybody, whatever the page
    const { counts } = second.body as StaffPage
    expect(counts.roles.length).toBeGreaterThan(0)
    for (const role of counts.roles) expect(roleIds).toContain(role.id)

    // one of a kind and several, as an address says them
    const named = async (query: string) => {
      const answer = await people(query)
      expect(answer.status, inspect(answer.body)).toBe(200)
      return (answer.body as StaffPage).items
    }
    const recording = await named('codes=assessment.entry.record')
    expect(recording).toHaveLength(2)
    for (const row of recording) expect(row.marks).toHaveProperty(['assessment.entry.record'])
    const [first, other] = counts.roles
    expect(await named(`roleIds=${first!.id}`)).toHaveLength(first!.many)
    expect(await named(`roleIds=${first!.id}&roleIds=${other!.id}&lasting=open`)).toHaveLength(
      first!.many + other!.many,
    )

    // past the last page is the last page, not an empty one
    const far = await people('page=40&limit=1')
    expect(far.status, inspect(far.body)).toBe(200)
    expect(far.body).toMatchObject({ total: 3, page: 3 })
  })

  it('refuses a filter the contract does not know, in the shape every refusal has', async () => {
    for (const query of ['state=everyone', 'lasting=never', 'roleIds=not-a-role', 'unitId=here']) {
      const refused = await people(query)
      expect(refused.status, query).toBe(400)
      expect(refused.body, query).toMatchObject({ _tag: 'BAD_REQUEST' })
    }
  })

  it('refuses review writes without the stage the client saw', async () => {
    const id = '019fd31f-0a15-7092-b49e-000000000001'
    for (const [suffix, body] of [
      ['decisions', { decision: 'approve' }],
      [
        'supplement-requests',
        { instructions: 'Proof', requirements: [{ label: 'Proof', kind: 'text', required: true }] },
      ],
    ] as const) {
      const response = await fetch(`${base}/api/assessment/review/instances/${id}/${suffix}`, {
        method: 'POST',
        headers: { cookie: `${sessionCookieName}=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect(response.status, suffix).toBe(400)
      expect(await response.json()).toMatchObject({ _tag: 'BAD_REQUEST' })
    }
  })
})
