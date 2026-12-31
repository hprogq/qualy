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
  CurrentViewer,
  SessionPresence,
  Viewer,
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
  sent as sentTo,
  writes,
  type Services,
} from './support/engine.ts'
import { NORTH, RULEBOOK } from './support/kinds.ts'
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
  // a turn is followed over a connection, which has a suite of its own
  const listeners = Layer.mergeAll(
    Layer.succeed(
      Viewer,
      Viewer.of((http) => Effect.provideService(http, CurrentViewer, { principal: undefined })),
    ),
    Layer.succeed(SessionPresence, SessionPresence.of({ isLive: () => Effect.succeed(false) })),
  )
  const web = yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(
        HttpApiBuilder.layer(Api.local(assistantApi)).pipe(
          Layer.provide(apiHandlers),
          Layer.provideMerge(
            Layer.mergeAll(
              session,
              listeners,
              HttpServer.layerServices,
              Layer.succeedContext(services),
            ),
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
        expect(open.open).toEqual([ROOMS, PEOPLE])
        expect(open.allowed).toEqual([])
        expect(open.materials).toEqual([{ id: RULEBOOK, icon: 'scroll-text', label: '会议室公约' }])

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

  it('has a text of the product go along with a message, as its sender may read it', async () => {
    // it is asked for a name as well, and either may be answered first
    const reply = writes('按《公约》quiet，八点以后请保持安静。')
    const provider = script(reply, reply)
    await run(
      provider,
      Effect.gen(function* () {
        const { admin } = yield* begin({ allowed: [] })
        const ask = yield* browserOf(admin.tenantId, admin.userId)
        const { body: made } = yield* ask('POST', '/conversations', {})
        const at = '/conversations/' + made.id
        const own = { type: 'person', id: admin.userId }
        const send = (revision: number, materials: readonly object[]) =>
          ask('POST', at + '/messages', {
            key: randomUUID(),
            revision,
            text: '说明一下',
            materials,
          })
        // what is not there for them is said, and nothing is sent without it
        for (const refused of [
          [{ from: RULEBOOK, id: 'keys' }],
          [
            { from: RULEBOOK, id: 'quiet' },
            { from: RULEBOOK, id: 'nowhere' },
          ],
          [{ from: 'rooms/nothing', id: 'quiet' }],
        ])
          expect(yield* send(0, refused)).toMatchObject({
            status: 409,
            body: { _tag: 'ASSISTANT_REFUSED', reason: 'attachment' },
          })
        expect(provider.used).toBe(0)
        const sent = yield* send(0, [
          { from: RULEBOOK, id: 'quiet' },
          { from: RULEBOOK, id: 'keys', within: own },
        ])
        expect(sent.status).toBe(200)
        let view = (yield* ask('GET', at)).body
        for (let i = 0; i < 400 && view.turn?.status === 'running'; i++) {
          yield* Effect.sleep(5)
          view = (yield* ask('GET', at)).body
        }
        // it is theirs: no ability is asked for, and all of it is there for the model
        expect(view.turn.status).toBe('completed')
        const told = provider.requests.flatMap((request) => sentTo(request).said).join('\n')
        expect(told).toContain('"name":"《公约》quiet","text":"晚上八点以后保持安静。"')
        expect(told).toContain('钥匙由管理员保管')
        const [message, reply] = view.entries
        const north = { type: 'office', id: NORTH, name: '北楼' }
        expect(message.files).toMatchObject([
          { name: 'quiet', icon: 'scroll-text', object: north },
          { name: 'keys', icon: 'scroll-text', object: north },
        ])
        // and a reply that names it leads to what it says
        expect(reply.cites).toMatchObject([
          { name: '《公约》quiet', text: '晚上八点以后保持安静。', object: north },
        ])
        expect(view.overview.sources).toEqual([
          { icon: 'building-2', name: '北楼，quiet' },
          { icon: 'building-2', name: '北楼，keys' },
        ])
        expect(yield* ask('GET', `${at}/messages/${message.id}/files/2`)).toMatchObject({
          body: { name: '《公约》keys', text: '钥匙由管理员保管，借用须登记。' },
        })
      }).pipe(Effect.scoped),
    )
  })
})
