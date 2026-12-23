import { randomUUID } from 'node:crypto'
import { Context, Effect, Layer } from 'effect'
import { HttpRouter, HttpServer, HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { beforeAll, describe, expect, it } from 'vitest'
import { Api } from '@qualy/api-kit/local'
import {
  AuthRequired,
  Authenticated,
  CurrentDisplayName,
  CurrentUser,
} from '@qualy/auth-contract/session'
import { postgresAvailable } from '@qualy/plugin-database/testkit'
import { assistantApi } from '../src/api.ts'
import { apiHandlers } from '../src/server/handlers.ts'
import {
  PEOPLE,
  ROOMS,
  attach,
  begin,
  calls,
  move,
  run,
  script,
  writes,
  type Services,
} from './support/engine.ts'
import { installWords } from './support/rooms.ts'

// The assistant as a browser reaches it: every address, with the engine behind
// it. What the engine does is proved in its own suites; here it is that a
// request gets there and that an answer fits what a browser was promised, with
// nothing in it that only a model is told.

beforeAll(installWords)

/** a browser of one person, on the engine this effect runs with */
const browserOf = Effect.fn('test.browser')(function* (tenantId: string, userId: string) {
  const services = yield* Effect.context<Services>()
  const session = Layer.succeed(
    Authenticated,
    Authenticated.of((http) =>
      Effect.gen(function* () {
        const { headers } = yield* HttpServerRequest.HttpServerRequest
        if (!headers['x-test-user']) return yield* new AuthRequired()
        return yield* http.pipe(
          Effect.provideService(CurrentUser, { tenantId, userId, sessionId: userId }),
          Effect.provideService(CurrentDisplayName, '林管理员'),
        )
      }),
    ),
  )
  const web = yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(
        HttpApiBuilder.layer(Api.local(assistantApi)).pipe(
          Layer.provide(apiHandlers),
          Layer.provideMerge(
            Layer.mergeAll(session, HttpServer.layerServices, Layer.succeedContext(services)),
          ),
        ),
        { disableLogger: true },
      ),
    ),
    ({ dispose }) => Effect.promise(dispose),
  )
  return (
    method: string,
    address: string,
    body?: unknown,
    headers: object = { 'x-test-user': '1' },
  ) =>
    Effect.promise(async () => {
      const response = await web.handler(
        new Request('https://app.invalid/api/assistant' + address, {
          method,
          headers: { ...headers, 'accept-language': 'zh-CN', 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
        Context.empty(),
      )
      const text = await response.text()
      // what a request that does not fit is told, the host puts into words
      return { status: response.status, body: text ? JSON.parse(text) : null }
    })
})

describe.runIf(postgresAvailable)('the assistant over http', () => {
  it('serves a conversation from its first message to its last decision', async () => {
    let booking = ''
    await run(
      script(
        writes('好的。'),
        () => calls(move(booking, '周五')),
        writes('请确认。'),
        writes('改好了。'),
      ),
      Effect.gen(function* () {
        const { admin, book } = yield* begin({ allowed: [] })
        booking = yield* book('二楼小会议室', '周四')
        const ask = yield* browserOf(admin.tenantId, admin.userId)

        expect(yield* ask('GET', '/abilities', undefined, {})).toMatchObject({ status: 401 })
        const { body: open } = yield* ask('GET', '/abilities')
        expect(open.abilities.map(({ code }: { code: string }) => code)).toEqual([ROOMS, PEOPLE])
        expect(open.allowed).toEqual([])

        const { body: made } = yield* ask('POST', '/conversations', {})
        const at = '/conversations/' + made.id
        const view = (since?: number) =>
          ask('GET', at + (since === undefined ? '' : '?since=' + since))
        const settled = Effect.gen(function* () {
          for (let i = 0; i < 400; i++) {
            const { body } = yield* view()
            if (body.turn?.status !== 'running') return body
            yield* Effect.sleep(5)
          }
          return yield* Effect.die(new Error('the turn did not end'))
        })
        const file = yield* attach(admin, '要求.txt', '周五下午')
        const first = yield* ask('POST', at + '/messages', {
          key: randomUUID(),
          revision: 0,
          text: '改到周五',
          attachmentIds: [file],
          ability: ROOMS,
        })
        expect(first.status).toBe(200)
        const gated = yield* settled
        expect(gated.waiting).toMatchObject({ kind: 'permission', ability: { code: ROOMS } })
        // only what a card shows of an ability, and not how it stands
        expect(Object.keys(gated.waiting.ability).toSorted()).toEqual([
          'code',
          'data',
          'name',
          'operations',
          'providers',
          'purpose',
        ])
        const { messageId } = gated.waiting
        yield* ask('POST', at + '/permissions', { messageId, decision: 'allow' })
        const offered = yield* settled
        const card = offered.entries.find(({ kind }: { kind: string }) => kind === 'change')
        expect(card).toMatchObject({
          status: 'pending',
          lines: [{ object: { name: '二楼小会议室' } }],
        })
        // no name of a tool and nothing it was sent reaches a browser
        expect(JSON.stringify(offered)).not.toMatch(/move_booking|search_rooms|params":\{"id/)

        const sent = offered.entries.find(({ kind }: { kind: string }) => kind === 'user')
        expect(yield* ask('GET', `${at}/messages/${sent.id}/files/1`)).toEqual({
          status: 200,
          body: { name: '要求.txt', text: '周五下午' },
        })
        expect(yield* ask('GET', `${at}/changes/${card.change}`)).toEqual({
          status: 200,
          body: { detail: { history: ['周四', '周五'] } },
        })
        expect((yield* ask('GET', `${at}/changes/none`)).status).toBe(400)
        expect(yield* ask('POST', `${at}/changes/${card.change}/check`)).toEqual({
          status: 200,
          body: { status: 'pending' },
        })
        expect(
          yield* ask('POST', `${at}/changes/${card.change}/decision`, { decision: 'object' }),
        ).toEqual({ status: 200, body: { status: 'done' } })
        const done = yield* settled
        expect(done.overview.grants).toMatchObject([{ change: card.change }])
        expect(yield* ask('DELETE', `${at}/changes/${card.change}/grant`)).toMatchObject({
          status: 200,
        })
        const last = yield* settled
        expect(last.overview.grants).toEqual([])
        // somebody who has all of it is not sent it again
        expect((yield* view(last.conversation.revision)).body).toMatchObject({
          entries: null,
          overview: null,
          conversation: { revision: last.conversation.revision },
        })

        const renamed = yield* ask('PUT', at + '/title', {
          revision: last.conversation.revision,
          title: '周会',
        })
        expect(renamed.body).toMatchObject({ title: '周会', titleSource: 'user' })
        expect((yield* ask('GET', '/conversations')).body).toMatchObject({
          displayName: '林管理员',
          items: [{ title: '周会' }, { title: '会议安排' }],
          nextCursor: null,
        })
        expect(yield* ask('DELETE', '/abilities/' + ROOMS)).toMatchObject({ status: 200 })
        expect((yield* ask('GET', '/abilities')).body.allowed).toEqual([])
        expect(yield* ask('DELETE', at)).toMatchObject({ status: 200, body: { id: made.id } })
        expect(yield* view()).toMatchObject({
          status: 409,
          body: { _tag: 'ASSISTANT_REFUSED', reason: 'missing' },
        })
      }).pipe(Effect.scoped),
    )
  })
})
