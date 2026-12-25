import { createHash } from 'node:crypto'
import { Effect, Layer } from 'effect'
import { HttpRouter, HttpServer } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import { Api } from '@qualy/api-kit/local'
import {
  layer as sessionLayer,
  presenceLayer,
  viewerLayer,
} from '@qualy/plugin-auth/server/session'
import { AuthConfig } from '@qualy/plugin-auth/server/sign-in'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { publicationApiGroup } from '../src/api.ts'
import { publicationApiHandlers } from '../src/server/http.ts'
import { ok, one, run, stackFor, type World, world } from './support/world.ts'

// The group as it is served, over the wire and with sessions: what a request
// gets back is what somebody can read, whatever a screen makes of it.

const COOKIE = 'qualy_session'
const SLUG = 'pub-http'

const signIn = (tenantId: string, people: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const { id: door } = one<{ id: string }>(
      yield* runSql(sql`
        insert into auth_providers (tenant_id, code, type, name, is_system)
        values (${tenantId}, 'local', 'local', 'Local', true) returning id`),
    )
    for (const [token, userId] of Object.entries(people)) {
      const hash = createHash('sha256').update(token).digest('hex')
      yield* runSql(sql`
        insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
        values (${tenantId}, ${userId}, ${door}, ${hash}, now() + interval '1 day')`)
    }
  })

const serve = (url: string) => {
  const web = HttpRouter.toWebHandler(
    HttpApiBuilder.layer(Api.local(publicationApiGroup)).pipe(
      Layer.provide(publicationApiHandlers),
      Layer.provideMerge(
        Layer.mergeAll(
          Layer.mergeAll(sessionLayer, viewerLayer, presenceLayer).pipe(
            Layer.provide(
              Layer.succeed(
                AuthConfig,
                AuthConfig.of({
                  defaultTenantSlug: SLUG,
                  sessionTtlSeconds: 3600,
                  secureCookies: false,
                  sessionCookieName: COOKIE,
                }),
              ),
            ),
          ),
          HttpServer.layerServices,
        ),
      ),
      Layer.provideMerge(stackFor(url)),
    ),
    { disableLogger: true },
  )
  return {
    dispose: web.dispose,
    ask: async (as: string, method: string, path: string, payload?: unknown) => {
      const response = await web.handler(
        new Request(`http://qualy.test${QUALY_API_PREFIX}${path}`, {
          method,
          ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
          headers: {
            cookie: `${COOKIE}=${as}`,
            ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
          },
        }),
      )
      const text = await response.text()
      return {
        status: response.status,
        text,
        body: (text === '' ? {} : JSON.parse(text)) as Record<string, any>,
      }
    },
  }
}

describe.runIf(postgresAvailable)('publications over the wire', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  let server: ReturnType<typeof serve>
  let w: World

  beforeAll(async () => {
    db = await createTestContext('publication-http')
    w = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const made = yield* world(SLUG)
          yield* signIn(made.t, {
            admin: made.users.admin,
            li: made.users.li,
            wang: made.users.wang,
          })
          return made
        }),
      ),
    )
    server = serve(db.url)
  })
  afterAll(async () => {
    await server?.dispose()
    await db?.dispose()
  })

  it('makes one, decides about it, shows it and tells what was done', async () => {
    const { ask } = server
    const rounds = `/assessment/batches/${w.batchId}/publications`
    const made = await ask('admin', 'POST', rounds, {
      name: ' 第一次公示 ',
      asOf: null,
      like: null,
    })
    expect(made.status, made.text).toBe(200)
    const { publication } = made.body
    expect(publication).toMatchObject({
      name: '第一次公示',
      state: 'draft',
      people: 5,
      timing: { kind: 'times', opensAt: null, closesAt: null },
      madeBy: 'Admin',
      confirmedAt: null,
      replaces: null,
      appeals: false,
    })
    expect(publication.asOf).toMatch(/:\d\d\.000Z$/)
    const at = `/assessment/publications/${publication.id}`

    const listed = await ask('admin', 'GET', rounds)
    expect(listed.body).toMatchObject({ total: 1, canMake: true })
    expect(Date.parse(listed.body['from'])).toBeLessThan(Date.parse(publication.asOf))

    const changed = await ask('admin', 'PATCH', at, {
      revision: publication.revision,
      notes: '有异议请在公示期内提出申诉',
      audience: {
        ...publication.audience,
        others: 'items',
        ranks: [w.types.school],
        order: 'rank',
      },
    })
    expect(changed.body['publication'].revision).toBe(publication.revision + 1)
    // nobody but its administrator until it is confirmed
    expect((await ask('li', 'GET', `${rounds}/mine`)).body['publications']).toEqual([])
    expect((await ask('li', 'GET', `${at}/mine`)).status).toBe(404)
    expect((await ask('li', 'GET', at)).status).toBe(403)

    const { contentHash, revision } = changed.body['publication']
    const seen = await ask('admin', 'POST', `${at}/confirmation`, { contentHash, revision })
    expect(seen.body['publication']).toMatchObject({ state: 'open', confirmedBy: 'Admin' })

    const mine = await ask('li', 'GET', `${at}/mine`)
    expect(mine.body).toMatchObject({
      name: '第一次公示',
      state: 'open',
      notes: '有异议请在公示期内提出申诉',
      seenAt: null,
      list: { shows: 'items', within: null, order: 'rank', orders: ['rank', 'name'] },
      mine: {
        displayName: '李四',
        places: [{ level: w.types.school, kind: 'School', place: 2, of: 5 }],
        previous: null,
        account: { total: '3.00' },
        since: [],
      },
    })

    const first = await ask('li', 'POST', `${at}/views`)
    expect(first.status, first.text).toBe(200)
    expect((await ask('li', 'GET', `${at}/mine`)).body).toMatchObject(first.body)
    expect((await ask('li', 'GET', `${rounds}/mine`)).body['publications']).toMatchObject([
      { name: '第一次公示', state: 'open', total: '3.00', ...first.body },
    ])

    const checked = await ask('admin', 'POST', `${at}/check`)
    expect(checked.body).toEqual({ intact: true, frame: true, differences: 0, people: [] })
    const ended = await ask('admin', 'POST', `${at}/end`, { reason: '规则有误，将重新公示' })
    expect(ended.body['publication']).toMatchObject({
      state: 'ended',
      closedBy: 'hand',
      endReason: '规则有误，将重新公示',
    })
    const told = await ask('admin', 'GET', `${at}/events?limit=2`)
    expect(told.body['items'].map(({ kind }: { kind: string }) => kind)).toEqual([
      'ended',
      'checked',
    ])
    const next = await ask('admin', 'GET', `${at}/events?limit=2&cursor=${told.body['nextCursor']}`)
    expect(next.body['items']).toMatchObject([
      { kind: 'confirmed', actorName: 'Admin' },
      {
        kind: 'changed',
        changes: {
          notes: { from: '', to: '有异议请在公示期内提出申诉' },
          audience: { from: { others: 'none' }, to: { others: 'items', order: 'rank' } },
        },
      },
    ])
    expect((await ask('admin', 'DELETE', at)).body).toMatchObject({ reason: 'confirmed' })
  })

  it('says of others what was decided, and nothing that was not', async () => {
    const { ask } = server
    const rounds = `/assessment/batches/${w.batchId}/publications`
    const { publication } = (
      await ask('admin', 'POST', rounds, { name: 'Open', asOf: null, like: null })
    ).body
    const at = `/assessment/publications/${publication.id}`
    await ask('admin', 'PATCH', at, {
      revision: 1,
      audience: {
        ...publication.audience,
        others: 'items',
        ranks: [w.types.school],
        order: 'rank',
      },
    })
    const { body } = await ask('admin', 'GET', at)
    await ask('admin', 'POST', `${at}/confirmation`, {
      contentHash: body['publication'].contentHash,
      revision: body['publication'].revision,
    })

    const others = await ask('li', 'GET', `${at}/people?level=${w.types.school}`)
    expect(others.status, others.text).toBe(200)
    expect(others.body['items']).toHaveLength(5)
    // the fields of a row are these and no others, so one added to the copy
    // later does not slip out with it
    for (const row of others.body['items']) {
      expect(Object.keys(row).sort()).toEqual([
        'businessNo',
        'displayName',
        'id',
        'place',
        'self',
        'tag',
        'total',
        'unit',
        'values',
      ])
      expect(row.businessNo).toBeNull()
    }
    // everything about the others that is on record and was not opened
    const { rows } = ok(
      await run(
        db.url,
        runSql<{ said: string }>(sql`
          select business_no as said from users where tenant_id = ${w.t} and business_no is not null
          union all select id::text from entries where tenant_id = ${w.t}
          union all select id::text from entry_revisions where tenant_id = ${w.t}
          union all select id::text from batch_participants where tenant_id = ${w.t}
          union all select id::text from users where tenant_id = ${w.t}
          union all select 'not this'`),
      ),
    )
    expect(rows.length).toBeGreaterThan(20)
    const own = await ask('li', 'GET', `${at}/mine`)
    const leaked = rows.map(({ said }) => said).filter((said) => others.text.includes(said))
    expect(leaked).toEqual([])
    // and their own page is about themselves only
    const theirs = rows.map(({ said }) => said).filter((said) => own.text.includes(said))
    const claims = own.body['mine'].claims as { id: string; currentRevision: { id: string } }[]
    expect(claims).toHaveLength(1)
    expect(theirs.sort()).toEqual(
      ['20260003', ...claims.flatMap(({ id, currentRevision }) => [id, currentRevision.id])].sort(),
    )
    // each question and claim in the version the account was worked out from
    expect(claims[0]).toMatchObject({
      status: 'approved',
      currentRevision: { payload: {} },
      recognition: { createdAt: expect.stringMatching(/Z$/) },
      worth: '2.00',
    })
    expect(own.body['mine'].items).toHaveLength(4)
    expect(own.body['mine'].items[0].currentRevision).toMatchObject({
      formConfig: { fields: [] },
      scoringConfig: { calculator: { ref: expect.any(String) } },
    })
    // the offence the office recorded is in the sums, and not among what is shown
    expect(own.body['list'].columns.map(({ name }: { name: string }) => name)).toEqual([
      'Service',
      'Race',
    ])
    expect(others.text).not.toContain('Offence')
  })

  it('names the ones that open and close with a stage, for whoever arranges the stages', async () => {
    const { ask } = server
    const rounds = `/assessment/batches/${w.batchId}/publications`
    const { stages } = (await ask('admin', 'GET', rounds)).body
    const make = async (name: string, timing: unknown) => {
      const { publication } = (await ask('admin', 'POST', rounds, { name, asOf: null, like: null }))
        .body
      const put = await ask('admin', 'PATCH', `/assessment/publications/${publication.id}`, {
        revision: publication.revision,
        timing,
      })
      expect(put.status, put.text).toBe(200)
      return put.body['publication']
    }
    const along = await make('随阶段公示', { kind: 'stage', stageId: stages[0].id })
    await make('自定时间公示', { kind: 'times', opensAt: null, closesAt: null })
    const following = await ask('admin', 'GET', `${rounds}/following`)
    expect(following.body).toEqual({
      items: [{ id: along.id, name: '随阶段公示', state: 'draft', stageId: stages[0].id }],
    })
    // ended before its stage, it does not last as long as that any more
    const { contentHash, revision } = along
    const at = `/assessment/publications/${along.id}`
    await ask('admin', 'POST', `${at}/confirmation`, { contentHash, revision })
    const ended = await ask('admin', 'POST', `${at}/end`, { reason: '规则有误' })
    expect(ended.body['publication'], ended.text).toMatchObject({ state: 'ended' })
    expect((await ask('admin', 'GET', `${rounds}/following`)).body).toEqual({ items: [] })
    expect((await ask('li', 'GET', `${rounds}/following`)).status).toBe(403)
  })

  it('refuses what cannot be read as a moment or a decision', async () => {
    const { ask } = server
    const rounds = `/assessment/batches/${w.batchId}/publications`
    const status = async (method: string, path: string, payload: unknown) =>
      (await ask('admin', method, path, payload)).status
    expect(await status('POST', rounds, { name: '', asOf: null, like: null })).toBe(400)
    // without an offset it is not one moment but one per reader
    expect(
      await status('POST', rounds, { name: 'One', asOf: '2026-12-24T00:00:00', like: null }),
    ).toBe(400)
    expect(
      await status('POST', rounds, { name: 'One', asOf: '2099-01-01T00:00:00+08:00', like: null }),
    ).toBe(422)
  })
})
