import { Effect, Layer, Schema } from 'effect'
import { HttpRouter, HttpServer, HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Api } from '@qualy/api-kit/local'
import { MAX_PAGE_SIZE, QUALY_API_PREFIX } from '@qualy/api-kit'
import { AuditAction, AuditArea, auditChanges } from '@qualy/audit-contract/action'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { Authenticated, CurrentUser } from '@qualy/auth-contract/session'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import type { Principal } from '@qualy/rbac-contract'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { openWorkbook, readTable, sheetsOf } from '@qualy/spreadsheet'
import { literal } from '@qualy/text'
import { entities as auditEntities } from '../src/db/entities.ts'
import { auditActions } from '../src/actions.ts'
import { auditApiGroup } from '../src/api.ts'
import { auditApiHandlers, serviceLayer } from '../src/server/index.ts'

// The trail as its page asks for it: acts and not events, narrowed by what the
// columns hold, over the days of whoever reads; and beside it every attempt to
// come in.

const closure = [...orgEntities, ...authEntities, ...auditEntities] as const
const READER = '11111111-1111-4111-8111-111111111111'
const ZONE = 'Asia/Shanghai'

const people = AuditArea.define({ id: 'people', name: literal('People'), order: 1 })
const words = AuditArea.define({ id: 'words', name: literal('Words'), order: 2 })
const Granted = AuditAction.define({
  code: 'test.role.grant',
  target: 'test.person',
  version: 1,
  area: people,
  name: literal('Grant a role'),
  details: Schema.Struct({}),
})
const Renamed = AuditAction.define({
  code: 'test.person.update',
  target: 'test.person',
  version: 1,
  area: people,
  name: literal('Edit a person'),
  fields: { name: literal('Name'), email: literal('Mailbox') },
  details: Schema.Struct({ fields: Schema.Array(Schema.String) }),
})
const Said = AuditAction.define({
  code: 'test.word.update',
  target: 'test.word',
  version: 1,
  area: words,
  name: literal('Change a word'),
  fields: { zh: literal('Chinese') },
  details: Schema.Struct({ changes: auditChanges }),
})
const catalog = compileActionCatalog([
  { owner: 'test', actions: [Granted, Renamed, Said] },
  { owner: 'audit', actions: auditActions },
])

interface Act {
  id: string
  actionCode: string
  actionName: string | null
  areaId: string | null
  actor: { id: string | null; name: string | null }
  targets: string[]
  many: number
  outcome: string
  changes: { name: string; from: string | null; to: string | null }[]
}
interface Page<Item> {
  items: Item[]
  total: number
  page: number
  pageSize: number
  facts: {
    column: string
    values: { key: string; many: number }[]
    scale: { mean: number } | null
  }[]
}

describe.runIf(postgresAvailable)('the trail, as served', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  let web: { handler: (request: Request) => Promise<Response>; dispose: () => Promise<void> }
  let tenant: string
  let foreign: string
  const requirePermission = vi.fn((principal: Principal, code: string) =>
    principal.userId === READER && code === 'audit.event.read'
      ? Effect.void
      : Effect.fail(new AccessDenied({ reason: 'not granted' })),
  )
  /** noon in China, so many days ago */
  const noon = (ago: number) =>
    sql`((now() at time zone ${ZONE})::date - ${ago}::int + time '12:00') at time zone ${ZONE}`
  const write = (statement: ReturnType<typeof sql<{ id: string }>>) =>
    Effect.runPromise(
      Effect.provide(runSql<{ id: string }>(statement), databaseFor(db.url, { entities: closure })),
    )
  const event = (
    ago: number,
    action: { readonly code: string; readonly target?: string },
    actor: string,
    target: string,
    more: {
      request?: string
      details?: unknown
      outcome?: string
      tenant?: string
      ip?: string
    } = {},
  ) =>
    write(sql<{ id: string }>`
      insert into audit_events
        (tenant_id, occurred_at, action_code, action_version, actor_kind, actor_label, target_kind,
         target_id, target_label, outcome, details, source, request_id, client_ip)
      values (${more.tenant ?? tenant}, ${noon(ago)}, ${action.code}, 1, 'user', ${actor},
              ${action.target ?? null}, ${target}, ${target}, ${more.outcome ?? 'success'},
              ${JSON.stringify(more.details ?? {})}::jsonb, 'http', ${more.request ?? null}::uuid,
              ${more.ip ?? '10.0.0.1'}::inet)
      returning id`)

  beforeAll(async () => {
    db = await createTestContext('audit-trail-http')
    const made = async (slug: string) =>
      (
        await write(
          sql<{
            id: string
          }>`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`,
        )
      ).rows[0]!.id
    tenant = await made('t')
    foreign = await made('u')
    // one request that gave a role to three people, and one that gave it to one
    const together = '33333333-3333-4333-8333-333333333333'
    for (const name of ['Deng', 'Song', 'Li'])
      await event(3, Granted, 'Cai', name, { request: together })
    await event(2, Granted, 'Cai', 'Wang', { request: '44444444-4444-4444-8444-444444444444' })
    await event(2, Renamed, 'Root', 'Deng', { details: { fields: ['name', 'email'] } })
    await event(1, Said, 'Root', 'number', {
      details: { changes: [{ field: 'zh', from: 'old', to: 'new' }] },
      ip: '10.0.0.9',
    })
    await event(1, Granted, 'Root', 'Zhang', { outcome: 'denied' })
    // an action no loaded plugin declares any more, one before the days that are told, and a stranger's
    await event(1, { code: 'gone.thing.do' }, 'Root', 'thing')
    await event(120, Renamed, 'Root', 'Old')
    // the end of a day in China, long before the days that are told
    await event(200, Said, 'Stranger', 'term', {
      tenant: foreign,
      details: {
        changes: [{ field: 'zh', from: null, to: { kind: 'day', at: '2026-06-30T15:59:59.999Z' } }],
      },
    })
    await event(1, Renamed, 'Stranger', 'Theirs', { tenant: foreign })

    const asNamed = Layer.succeed(
      Authenticated,
      Authenticated.of((httpEffect) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          return yield* Effect.provideService(httpEffect, CurrentUser, {
            tenantId: request.headers['x-probe-tenant'] ?? tenant,
            userId: request.headers['x-probe-user'] ?? READER,
            sessionId: 'audit-probe',
          })
        }),
      ),
    )
    web = HttpRouter.toWebHandler(
      HttpApiBuilder.layer(Api.local(auditApiGroup)).pipe(
        Layer.provide(auditApiHandlers),
        Layer.provideMerge(Layer.mergeAll(asNamed, HttpServer.layerServices)),
        Layer.provideMerge(serviceLayer),
        Layer.provideMerge(databaseFor(db.url, { entities: closure })),
        Layer.provideMerge(Layer.succeed(AuditActionCatalog, catalog)),
        // This boundary test asserts the permission and principal passed to
        // RBAC; the policy graph is covered by the RBAC service suites.
        Layer.provideMerge(
          Layer.succeed(Rbac, { require: requirePermission } as unknown as Rbac['Service']),
        ),
      ),
      { disableLogger: true },
    )
  })

  afterAll(async () => {
    await web?.dispose()
    await db?.dispose()
  })

  const send = (at: string, init: RequestInit = {}) =>
    web.handler(new Request(`http://qualy.test${QUALY_API_PREFIX}${at}`, init))
  const ask = async <Body>(at: string, query: Record<string, string> = {}, headers = {}) => {
    const response = await send(
      `${at}?${new URLSearchParams({ zone: ZONE, ...query }).toString()}`,
      {
        headers,
      },
    )
    return { status: response.status, body: (await response.json()) as Body }
  }
  const acts = async (query: Record<string, string> = {}) =>
    (await ask<Page<Act>>('/audit/acts', query)).body
  const day = async (ago: number) =>
    (
      await write(
        sql<{
          id: string
        }>`select to_char((now() at time zone ${ZONE})::date - ${ago}::int, 'YYYY-MM-DD') as id`,
      )
    ).rows[0]!.id

  it('tells what one request did of one kind as one act, the latest first', async () => {
    const page = await acts()
    expect(page).toMatchObject({ total: 6, page: 1, pageSize: 50 })
    const granted = page.items.find((one) => one.many === 3)!
    expect(granted).toMatchObject({
      actionName: 'Grant a role',
      areaId: 'people',
      actor: { id: null, name: 'Cai' },
      targets: ['Deng', 'Song', 'Li'],
    })
    expect(page.items.at(-1)).toEqual(granted)
    // a code nobody declares keeps its place, and says that it has no name
    expect(page.items.find((one) => one.actionCode === 'gone.thing.do')).toMatchObject({
      actionName: null,
      areaId: null,
    })
    // how many things were acted on, over all of it
    const many = page.facts.find((one) => one.column === 'many')!
    expect(Math.round(many.scale!.mean * page.total)).toBe(8)
  })

  it('says what was changed, by the names the action gives its fields', async () => {
    const { items } = await acts()
    const of = (code: string) => items.find((one) => one.actionCode === code)?.changes
    expect(of(Renamed.code)).toEqual([
      { name: 'Name', from: null, to: null },
      { name: 'Mailbox', from: null, to: null },
    ])
    expect(of(Said.code)).toEqual([{ name: 'Chinese', from: 'old', to: 'new' }])
  })

  it('says a day by the calendar and in the language of whoever reads it', async () => {
    const at = async (zone: string, language: string) =>
      (
        await ask<Page<Act>>(
          '/audit/acts',
          { zone, targetKind: 'test.word', targetId: 'term' },
          { 'x-probe-tenant': foreign, 'accept-language': language },
        )
      ).body.items[0]?.changes[0]?.to
    expect(await at(ZONE, 'zh-CN')).toBe('2026年6月30日')
    expect(await at('Pacific/Auckland', 'en-US')).toBe('July 1, 2026')
  })

  it('finds an act by anything it was done to, and keeps it whole', async () => {
    const { items, total } = await acts({ search: 'song' })
    expect(total).toBe(1)
    expect(items[0]).toMatchObject({ many: 3 })
    expect((await acts({ search: '44444444-4444-4444-8444-444444444444' })).total).toBe(1)
    expect((await acts({ search: '%' })).total).toBe(0)
  })

  it('is narrowed by a column, and says what the others still hold', async () => {
    const page = await acts({ filter: JSON.stringify({ who: ['Cai'] }) })
    expect(page.total).toBe(2)
    const held = (column: string) =>
      page.facts.find((one) => one.column === column)!.values.map(({ key }) => key)
    expect(held('act')).toEqual([Granted.code])
    // what may be chosen instead of what is chosen
    expect(held('who').toSorted()).toEqual(['Cai', 'Root'])
    expect((await acts({ filter: JSON.stringify({ ok: ['denied'] }) })).total).toBe(1)
    expect((await acts({ sort: 'at', limit: '1' })).items[0]).toMatchObject({ many: 3 })
  })

  it('is of one part of the product, of one kind of thing, or of one thing', async () => {
    expect((await acts({ area: 'words' })).total).toBe(1)
    expect((await acts({ area: 'nothing' })).total).toBe(0)
    expect((await acts({ kinds: 'test.word,test.place' })).total).toBe(1)
    const own = await acts({ targetKind: 'test.person', targetId: 'Deng' })
    expect(own.items.map((one) => one.actionCode)).toEqual([Renamed.code, Granted.code])
    // of something in particular it is told as far back as it goes
    const old = { targetKind: 'test.person', targetId: 'Old' }
    expect((await acts(old)).total).toBe(1)
    expect((await acts({ ...old, from: await day(2) })).total).toBe(0)
  })

  it('counts its days on the calendar of whoever reads', async () => {
    const [three, two] = [await day(3), await day(2)]
    expect((await acts({ from: three, to: three })).total).toBe(1)
    expect((await acts({ from: three, to: two })).total).toBe(3)
    // noon in China is the evening before in Honolulu
    const { body } = await ask<Page<Act>>('/audit/acts', {
      zone: 'Pacific/Honolulu',
      from: await day(4),
      to: await day(4),
    })
    expect(body.total).toBe(1)
    const { body: summary } = await ask<{
      days: { many: number; failed: number }[]
      areas: { id: string; many: number }[]
    }>('/audit/summary')
    expect(summary.days).toHaveLength(90)
    expect(summary.days.slice(-4)).toEqual([
      { many: 1, failed: 0 },
      { many: 2, failed: 0 },
      { many: 3, failed: 1 },
      { many: 0, failed: 0 },
    ])
    expect(summary.areas.map(({ id, many }) => [id, many])).toEqual([
      ['people', 4],
      ['words', 1],
    ])
  })

  it('opens one act with everything it was done to, and what was done around it', async () => {
    const granted = (await acts()).items.find((one) => one.many === 3)!
    const { body } = await ask<{ act: Act & { requestId: string; near: Act[] } }>(
      `/audit/acts/${granted.id}`,
    )
    expect(body.act).toMatchObject({
      id: granted.id,
      requestId: '33333333-3333-4333-8333-333333333333',
      near: [],
    })
    const { body: targets } = await ask<Page<{ name: string }>>(
      `/audit/acts/${granted.id}/targets`,
      { limit: '2', page: '2' },
    )
    expect(targets).toMatchObject({ total: 3, page: 2, items: [{ name: 'Li' }] })
    const theirs = (await ask<Page<Act>>('/audit/acts', {}, { 'x-probe-tenant': foreign })).body
    expect(theirs.items.map((one) => one.targets)).toEqual([['Theirs']])
    // an event of somebody else's trail is no event here
    expect((await ask(`/audit/acts/${theirs.items[0]!.id}`)).body).toEqual({ act: null })
  })

  it('tells every attempt to come in, by whom and through which door', async () => {
    const seed = await write(sql<{ id: string }>`
      with type as (insert into org_types (tenant_id, name) values (${tenant}, 'Root type') returning id),
      node as (insert into org_nodes (tenant_id, org_type_id, name, path, depth)
               select ${tenant}, id, 'Root', 'r', 0 from type returning id),
      kind as (insert into user_types (tenant_id, code, name, placement_mode)
               values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id)
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, business_no)
      select ${tenant}, 'Xu Yu', kind.id, node.id, 'T2017' from kind, node returning id`)
    const user = seed.rows[0]!.id
    const door = (
      await write(sql<{ id: string }>`insert into auth_providers (tenant_id, code, type, name)
        values (${tenant}, 'cas', 'cas', 'Campus') returning id`)
    ).rows[0]!.id
    const attempt = (ago: number, outcome: string, who: string | null, agent: string) =>
      write(sql<{ id: string }>`insert into sign_in_events
        (tenant_id, occurred_at, provider_id, provider_type, provider_code, user_id, outcome, reason_code, client_ip, user_agent)
        values (${tenant}, ${noon(ago)}, ${door}, 'cas', 'cas', ${who}::uuid, ${outcome},
                ${outcome === 'success' ? null : 'external-rejected'}, '10.1.1.1'::inet, ${agent}) returning id`)
    const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36'
    await attempt(1, 'success', user, chrome)
    await attempt(1, 'failure', null, 'Mozilla/5.0 (Windows NT 10.0) Edg/140.0 Chrome/140.0')
    await attempt(0, 'success', user, chrome)
    const { body } = await ask<
      Page<{ user: { name: string; businessNo: string } | null; outcome: string }> & {
        people: number
        doors: { name: string }[]
        users: { id: string; name: string }[]
      }
    >('/audit/sign-ins')
    expect(body).toMatchObject({
      total: 3,
      people: 1,
      doors: [{ id: door, name: 'Campus' }],
      users: [{ id: user, name: 'Xu Yu' }],
    })
    expect(body.items[0]).toMatchObject({ user: { name: 'Xu Yu', businessNo: 'T2017' } })
    const held = (column: string) =>
      body.facts.find((one) => one.column === column)!.values.map(({ key }) => key)
    expect(held('ok')).toEqual(['success', 'external-rejected'])
    expect(held('device')).toEqual(['Chrome/macOS', 'Edge/Windows'])
    expect((await ask<Page<unknown>>('/audit/sign-ins', { search: 't2017' })).body.total).toBe(2)
    const { body: days } = await ask<{ days: { many: number; failed: number }[] }>(
      '/audit/sign-ins/summary',
    )
    expect(days.days.slice(-2)).toEqual([
      { many: 2, failed: 1 },
      { many: 1, failed: 0 },
    ])
  })

  it('goes out as a workbook of what is listed, and that is an act as well', async () => {
    const response = await send('/audit/exports', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept-language': 'en-US' },
      body: JSON.stringify({ ledger: 'acts', zone: ZONE, area: 'people', sources: false }),
    })
    expect(response.status).toBe(200)
    const book = await openWorkbook(new Uint8Array(await response.arrayBuffer()))
    const [sheet] = sheetsOf(book)
    const { rows } = readTable(book, sheet!.name, { headerRow: 1 })
    expect(rows).toHaveLength(4)
    const [last] = (await acts({ area: 'trail' })).items
    expect(last).toMatchObject({ actionCode: 'audit.trail.export', many: 1 })
  })

  it('refuses what it cannot read, and whoever may not', async () => {
    const status = async (query: Record<string, string>) => (await ask('/audit/acts', query)).status
    expect(await status({ zone: 'Mars/Olympus' })).toBe(400)
    expect(await status({ from: '2026-02-30' })).toBe(400)
    expect(await status({ filter: '[' })).toBe(400)
    expect((await acts({ page: '-1', limit: '1000000' })).pageSize).toBe(MAX_PAGE_SIZE)
    for (const at of [
      '/audit/acts',
      '/audit/summary',
      '/audit/sign-ins',
      '/audit/sign-ins/summary',
    ]) {
      const refused = await ask(at, {}, { 'x-probe-user': 'somebody' })
      expect(refused).toMatchObject({ status: 403, body: { _tag: 'ACCESS_DENIED' } })
    }
  })
})
