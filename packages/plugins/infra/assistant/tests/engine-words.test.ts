import { createServer } from 'node:http'
import { Deferred, Effect, Fiber, Layer, Stream } from 'effect'
import { HttpRouter, HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { NodeHttpServer } from '@effect/platform-node'
import WebSocket from 'ws'
import { beforeAll, describe, expect, it } from 'vitest'
import { Api } from '@qualy/api-kit/local'
import { LIVE_CLOSE, LIVE_PONG } from '@qualy/api-kit/live-socket'
import {
  Authenticated,
  AuthRequired,
  CurrentViewer,
  SessionPresence,
  Viewer,
} from '@qualy/auth-contract/session'
import { postgresAvailable } from '@qualy/plugin-database/testkit'
import { assistantApi } from '../src/api.ts'
import { apiHandlers } from '../src/server/handlers.ts'
import type { Current } from '../src/view.ts'
import { WORDS_SUBPROTOCOL, type Heard } from '../src/words.ts'
import {
  LOCALE,
  ROOMS,
  begin,
  call,
  calls,
  note,
  run,
  script,
  writes,
  type Services,
} from './support/engine.ts'
import { installWords } from './support/rooms.ts'

// What is heard of a turn while it runs. Whoever puts together what came has
// the same on the screen as somebody who asked for the conversation at that
// moment, and is told when to ask for it.

beforeAll(installWords)

interface Seen {
  writing: string
  current: Current | null
  /** how often something was written down */
  changed: number
}
/** what a page has of it once it has heard all of these */
const together = (heard: readonly Heard[]): Seen =>
  heard.reduce<Seen>(
    (seen, one) => {
      switch (one.kind) {
        case 'sync':
          return { ...seen, writing: one.writing ?? '', current: one.current }
        case 'words':
          expect(one.at).toBeLessThanOrEqual(seen.writing.length)
          return { ...seen, writing: seen.writing.slice(0, one.at) + one.text }
        case 'step':
          return { ...seen, current: one.current }
        case 'text': {
          const { current } = seen
          return {
            ...seen,
            current: current && {
              ...current,
              text: (current.text ?? '').slice(0, one.at) + one.text,
            },
          }
        }
        case 'changed':
          return { ...seen, changed: seen.changed + 1 }
      }
    },
    { writing: '', current: null, changed: 0 },
  )

/** follows a turn from here to its end */
const following = Effect.fn('test.following')(function* (
  service: Effect.Success<ReturnType<typeof begin>>['service'],
  as: Parameters<typeof service.follow>[0],
  id: string,
  turn: string,
) {
  const heard: Heard[] = []
  const { sync, messages } = yield* service.follow(as, id, turn, LOCALE)
  heard.push(sync)
  const fiber = yield* messages.pipe(
    Stream.runForEach((one) => Effect.sync(() => void heard.push(one))),
    Effect.forkScoped,
  )
  return {
    heard,
    over: Fiber.join(fiber),
    until: (right: (seen: Seen) => boolean) =>
      Effect.gen(function* () {
        while (!right(together(heard))) yield* Effect.sleep('5 millis')
        return together(heard)
      }).pipe(Effect.timeout('5 seconds')),
  }
})

describe.runIf(postgresAvailable)('what is heard of a turn', () => {
  it('is its words as they come, and that it was written down', async () => {
    const rest = Deferred.makeUnsafe<void>()
    const provider = script({
      ...writes('有两间空着，'),
      later: { content: '都可以坐十个人。', after: Deferred.await(rest) },
    })
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read, service, admin, id } = yield* begin()
        const { id: turn } = yield* post('有哪些会议室？')
        const page = yield* following(service, admin, id, turn)
        yield* page.until(({ writing }) => writing === '有两间空着，')
        yield* Deferred.succeed(rest, undefined)
        yield* page.over
        const { writing, changed } = together(page.heard)
        // it is in the conversation by then, and no words that are still written
        expect(writing).toBe('')
        expect(changed).toBeGreaterThan(0)
        // as far as it was told before that; the rest of it is read with the conversation
        const down = page.heard.findIndex(({ kind }) => kind === 'changed')
        expect('有两间空着，都可以坐十个人。').toContain(
          together(page.heard.slice(0, down)).writing,
        )
        expect((yield* read).turn?.status).toBe('completed')
      }).pipe(Effect.scoped),
    )
  })

  it('is what it is at, down to the names of what it writes', async () => {
    const rest = Deferred.makeUnsafe<void>()
    const wanted = [
      { room: '一楼会议室', time: '周三上午' },
      { room: '二楼小会议室', time: '周四下午' },
    ]
    const held = JSON.stringify({ rooms: wanted, note }).split('"二楼小会议室"')[1]!.length
    const provider = script(
      {
        ...calls(call('book_rooms', { rooms: wanted, note })),
        later: { held, after: Deferred.await(rest) },
      },
      writes('等您决定。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read, service, admin, id } = yield* begin()
        const { id: turn } = yield* post('订两间', { ability: ROOMS })
        const page = yield* following(service, admin, id, turn)
        const half = yield* page.until(({ current }) => current?.names.length === 1)
        // the same as somebody is told who asks for the conversation
        expect(half.current).toEqual((yield* read).turn?.current)
        yield* Deferred.succeed(rest, undefined)
        yield* page.over
        // what it did is written down before it is said to be at nothing
        const over = page.heard.findLastIndex((one) => one.kind === 'step' && one.current === null)
        expect(page.heard.slice(0, over).some(({ kind }) => kind === 'changed')).toBe(true)
        expect(together(page.heard).current).toBeNull()
      }).pipe(Effect.scoped),
    )
  })

  it('is nothing of a turn that is over, or that does not run here', async () => {
    await run(
      script(writes('好的。')),
      Effect.gen(function* () {
        const { say, service, admin, id } = yield* begin()
        const { turn } = yield* say('你好')
        for (const one of [turn!.id, '0199a0b0-0000-7000-8000-0000000000ff']) {
          const { sync, messages } = yield* service.follow(admin, id, one, LOCALE)
          expect(sync).toEqual({ kind: 'sync', revision: 0, writing: null, current: null })
          expect(yield* Stream.runCollect(messages)).toEqual([])
        }
      }).pipe(Effect.scoped),
    )
  })

  it('is nothing of a turn of another conversation, whoever names it', async () => {
    const provider = script({
      ...writes('有两间'),
      later: { content: '……', after: Effect.never },
    })
    await run(
      provider,
      Effect.gen(function* () {
        const { post, service, admin, id, colleague } = yield* begin()
        const { id: turn } = yield* post('有哪些会议室？')
        const page = yield* following(service, admin, id, turn)
        yield* page.until(({ writing }) => writing === '有两间')
        // each of these conversations is theirs to read, and the turn is of none of them
        for (const as of [colleague, admin]) {
          const { id: own } = yield* service.create(as)
          const { sync, messages } = yield* service.follow(as, own, turn, LOCALE)
          expect(sync).toMatchObject({ writing: null, current: null })
          expect(yield* Stream.runCollect(messages)).toEqual([])
        }
        yield* service.cancel(admin, id, turn)
      }).pipe(Effect.scoped),
    )
  })

  it('says that it was stopped, with what there is of it kept', async () => {
    const provider = script({
      ...writes('有两间'),
      later: { content: '……', after: Effect.never },
    })
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read, service, admin, id } = yield* begin()
        const { id: turn } = yield* post('有哪些会议室？')
        const page = yield* following(service, admin, id, turn)
        yield* page.until(({ writing }) => writing === '有两间')
        yield* service.cancel(admin, id, turn)
        yield* page.over.pipe(Effect.timeout('3 seconds'))
        expect(together(page.heard).changed).toBeGreaterThan(0)
        expect((yield* read).turn).toMatchObject({ status: 'interrupted', broken: 'stopped' })
      }).pipe(Effect.scoped),
    )
  })

  it('reaches a page over a connection of its own, and nobody else', async () => {
    const rest = Deferred.makeUnsafe<void>()
    const provider = script({
      ...writes('有两间空着，'),
      later: { content: '都可以坐十个人。', after: Deferred.await(rest) },
    })
    const port = 3291
    const base = `http://127.0.0.1:${String(port)}`
    await run(
      provider,
      Effect.gen(function* () {
        const { post, service, admin, id, colleague } = yield* begin()
        const services = yield* Effect.context<Services>()
        // whoever the cookie says is there; the real middlewares are auth's to prove
        const people = new Map([
          ['admin', admin],
          ['other', colleague],
        ])
        const sessions = Layer.mergeAll(
          Layer.succeed(
            Viewer,
            Viewer.of((http) =>
              Effect.flatMap(HttpServerRequest.HttpServerRequest, ({ headers }) =>
                Effect.provideService(http, CurrentViewer, {
                  principal: people.get(headers['cookie'] ?? ''),
                }),
              ),
            ),
          ),
          Layer.succeed(
            Authenticated,
            Authenticated.of(() => Effect.fail(new AuthRequired())),
          ),
          Layer.succeed(
            SessionPresence,
            SessionPresence.of({ isLive: () => Effect.succeed(true) }),
          ),
        )
        yield* Layer.build(
          HttpRouter.serve(
            HttpApiBuilder.layer(Api.local(assistantApi)).pipe(
              Layer.provide(apiHandlers),
              Layer.provide(sessions),
            ),
            { disableLogger: true },
          ).pipe(
            Layer.provide(NodeHttpServer.layer(createServer, { port })),
            Layer.provide(sessions),
            Layer.provide(Layer.succeedContext(services)),
          ),
        )
        const { id: turn } = yield* post('有哪些会议室？')
        const dial = (cookie: string, protocol = WORDS_SUBPROTOCOL) => {
          const socket = new WebSocket(
            `${base.replace('http', 'ws')}/api/assistant/conversations/${id}/words?turn=${turn}&locale=${LOCALE}`,
            [protocol],
            { headers: { cookie, origin: base } },
          )
          const heard: Heard[] = []
          socket.on('message', (data) => {
            const one = JSON.parse(String(data)) as Heard | { kind: 'heartbeat' }
            if (one.kind === 'heartbeat') socket.send(LIVE_PONG)
            else heard.push(one)
          })
          const closed = new Promise<number>((resolve) => {
            socket.on('close', resolve)
            socket.on('error', () => undefined)
          })
          return { heard, closed }
        }
        const page = dial('admin')
        yield* Effect.gen(function* () {
          while (together(page.heard).writing !== '有两间空着，') yield* Effect.sleep('5 millis')
        }).pipe(Effect.timeout('5 seconds'))
        expect(service.seats.open()).toBe(1)
        // another person's conversation, nobody's session, and a page of another version
        expect(yield* Effect.promise(() => dial('other').closed)).toBe(LIVE_CLOSE.forbidden)
        expect(yield* Effect.promise(() => dial('').closed)).toBe(LIVE_CLOSE.unauthenticated)
        expect(yield* Effect.promise(() => dial('admin', 'qualy.live.1').closed)).toBe(
          LIVE_CLOSE.unsupported,
        )
        yield* Deferred.succeed(rest, undefined)
        // over with the turn, and there is nothing to dial again for
        expect(yield* Effect.promise(() => page.closed)).toBe(LIVE_CLOSE.over)
        expect(together(page.heard).changed).toBeGreaterThan(0)
        while (service.seats.open() > 0) yield* Effect.sleep('5 millis')
      }).pipe(Effect.scoped),
    )
  })
})
