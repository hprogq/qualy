import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { PLATFORM_TOOLS } from '../src/capability.ts'
import { SYSTEM } from '../src/server/prompt.ts'
import {
  LOCALE,
  PEOPLE,
  ROOMS,
  begin,
  call,
  calls,
  kindsIn,
  move,
  run,
  script,
  sent,
  writes,
} from './support/engine.ts'
import { behaviour, installWords } from './support/rooms.ts'

// What an ability needs before it is used, and what a question holds back
// (docs/architecture/assistant.md, 4.4 to 4.6 and 5).

beforeAll(installWords)

const search = (query = '') => call('search_rooms', { query })

describe.runIf(postgresAvailable)('an ability in a conversation', () => {
  it('is opened, asked about once, and used from then on', async () => {
    const provider = script(
      calls(call('open_ability', { code: ROOMS })),
      calls(search(), search('二楼')),
      writes('有两间会议室。'),
      calls(search('三楼')),
      writes('有一间。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, permit, settled, audited, id, service, admin } = yield* begin({ allowed: [] })
        const asked = yield* say('有哪些会议室？')
        expect(asked.turn).toMatchObject({ status: 'permission', errorCode: null })
        expect(asked.waiting).toMatchObject({
          kind: 'permission',
          ability: {
            code: ROOMS,
            name: '会议室预订',
            purpose: '查询会议室，预订、改期和取消',
            data: ['会议室和本人的预订'],
            operations: expect.arrayContaining([
              { label: '调整预订时间', always: false },
              { label: '取消预订', always: true },
            ]),
          },
        })
        expect(kindsIn(asked)).toEqual(['user', 'permission asked'])
        const [first, second] = provider.requests.map(sent)
        // the same constant whatever the conversation is about, and only what is open is offered
        expect(first!.system).toBe(SYSTEM)
        expect(first!.tools).toEqual(PLATFORM_TOOLS)
        expect(first!.facts).toContain(`- ${ROOMS} | 会议室预订 | `)
        expect(first!.facts).toContain('- rooms/booking | Booking | needs id (booking)')
        expect(first!.facts).toContain('- rooms/floor | Floor plan | needs floor, side')
        expect(first!.facts).toContain(
          '- rooms/office | Office rooms | needs within (office) | takes id (room)',
        )
        expect(first!.facts).not.toContain('rooms/admin')
        expect(second!.tools).toEqual([
          ...PLATFORM_TOOLS,
          'search_rooms',
          'read_booking',
          'book_room',
          'book_rooms',
          'move_booking',
          'release_booking',
          'invite_guests',
        ])
        expect(second!.said.at(-1)).toContain('Look for a room before booking one.')

        const { messageId } = asked.waiting as { messageId: string }
        const clicks = yield* Effect.all([permit(messageId, 'allow'), permit(messageId, 'allow')], {
          concurrency: 2,
        })
        expect(clicks).toEqual([{ id }, { id }])
        const done = yield* settled
        // the whole reply ran, once, and nothing of it was asked of the model again
        expect(kindsIn(done)).toEqual([
          'user',
          'permission allow',
          'step done',
          'step done',
          'text',
        ])
        expect(done.entries).toContainEqual(
          expect.objectContaining({ label: '查找会议室', outcome: '找到 1 间' }),
        )
        expect(provider.used).toBe(3)
        expect(yield* audited).toEqual([
          {
            ability: ROOMS,
            operation: null,
            change: null,
            object: null,
            version: null,
            by: 'card',
            scope: null,
            result: 'allowed',
          },
        ])
        // one word covers the whole of the ability, here and in the next conversation
        expect(kindsIn(yield* say('三楼呢？')).slice(-3)).toEqual(['user', 'step done', 'text'])
        expect((yield* service.abilities(admin, LOCALE)).allowed.map(({ code }) => code)).toEqual([
          ROOMS,
        ])
      }),
    )
  })

  it('is left alone when they say no, and asked about again after they write', async () => {
    const provider = script(
      calls(search()),
      calls(search('二楼')),
      writes('那我帮不上忙了。'),
      calls(search()),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, permit, settled, audited } = yield* begin({ allowed: [] })
        const asked = yield* say('有哪些会议室？', { ability: ROOMS })
        yield* permit((asked.waiting as { messageId: string }).messageId, 'decline')
        const done = yield* settled
        // that they said no is one line, however often the model tries
        expect(kindsIn(done)).toEqual(['user', 'permission decline', 'text'])
        expect(sent(provider.requests[1]!).said.at(-1)).toContain('"error":"user-declined"')
        expect(sent(provider.requests[2]!).said.at(-1)).toContain('"error":"user-declined"')
        expect(sent(provider.requests[1]!).tools).toEqual(PLATFORM_TOOLS)
        expect((yield* audited).map(({ result }) => result)).toEqual(['declined'])
        const again = yield* say('还是查一下吧')
        expect(again.waiting).toMatchObject({ kind: 'permission' })
      }),
    )
  })

  it('is asked about one at a time', async () => {
    const provider = script(
      calls(call('open_ability', { code: PEOPLE })),
      calls(search(), call('find_person', { name: '小周' })),
      writes('查到了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, permit, settled } = yield* begin({ allowed: [] })
        const first = yield* say('会议室和小周', { ability: ROOMS })
        expect(first.waiting).toMatchObject({ ability: { code: ROOMS } })
        yield* permit((first.waiting as { messageId: string }).messageId, 'allow')
        const second = yield* settled
        expect(second.waiting).toMatchObject({ ability: { code: PEOPLE } })
        yield* permit((second.waiting as { messageId: string }).messageId, 'decline')
        const done = yield* settled
        expect(kindsIn(done)).toEqual([
          'user',
          'permission allow',
          'permission decline',
          'step done',
          'text',
        ])
        expect(sent(provider.requests[2]!).whole).not.toContain('of the archive')
      }),
    )
  })

  it('waits for no answer when they go on writing', async () => {
    const provider = script(calls(search()), writes('好的。'), calls(search()))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, permit } = yield* begin({ allowed: [] })
        const asked = yield* say('有哪些会议室？', { ability: ROOMS })
        const { messageId } = asked.waiting as { messageId: string }
        const done = yield* say('先不用查了')
        expect(kindsIn(done)).toEqual(['user', 'permission skipped', 'user', 'text'])
        // what it had wanted to do is nothing the model did
        expect(sent(provider.requests[1]!).said.join('\n')).not.toContain('search_rooms')
        expect(yield* Effect.flip(permit(messageId, 'allow'))).toMatchObject({ reason: 'conflict' })
        expect((yield* say('还是查一下')).waiting).toMatchObject({ kind: 'permission' })
      }),
    )
  })

  it.each(['close', 'permissions', 'terms'] as const)(
    'cannot be allowed any more after %s',
    async (how) => {
      const provider = script(calls(search()), writes('现在用不了。'))
      await run(
        provider,
        Effect.gen(function* () {
          const { say, permit, read, change } = yield* begin({ allowed: [] })
          const asked = yield* say('有哪些会议室？', { ability: ROOMS })
          const { messageId } = asked.waiting as { messageId: string }
          if (how === 'close') {
            yield* change({ kind: 'close', capabilities: [ROOMS] })
            yield* change({ kind: 'open', capabilities: [ROOMS] })
          } else if (how === 'permissions')
            yield* runSql(sql`delete from role_permissions where permission_id in
              (select id from permissions where code = 'llm.tenant.manage')`)
          else
            yield* runSql(sql`update llm_features set conditions = '[]' where feature = ${ROOMS}`)
          const lapsed = yield* read
          expect(lapsed.waiting).toBeNull()
          expect(lapsed.turn).toMatchObject({
            status: 'interrupted',
            errorCode: 'capability-unavailable',
          })
          expect(kindsIn(lapsed)).toEqual(['user', 'permission unavailable'])
          expect(yield* Effect.flip(permit(messageId, 'allow'))).toMatchObject({
            reason: how === 'close' ? 'conflict' : 'unavailable',
          })
          expect(kindsIn(yield* read)).toEqual(['user', 'permission unavailable'])
        }),
      )
    },
  )

  it('gives nothing back when it was closed while it looked', async () => {
    const provider = script(calls(search()), writes('现在用不了。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, change } = yield* begin()
        behaviour.meanwhile = change({ kind: 'close', capabilities: [ROOMS] }).pipe(Effect.orDie)
        const done = yield* say('有哪些会议室？', { ability: ROOMS })
        expect(kindsIn(done)).toEqual(['user', 'step refused', 'text'])
        const kept = yield* runSql(sql`select parts::text as parts from assistant_messages`)
        expect(JSON.stringify(kept.rows)).not.toContain('二楼小会议室')
        expect(sent(provider.requests[1]!).said.at(-1)).toContain('"error":"unavailable"')
      }),
    )
  })

  it('is no longer sent once it may not be used, and comes back with a new yes', async () => {
    const provider = script(
      calls(call('find_person', { name: '小周' })),
      writes('找到了。'),
      writes('好的。'),
      calls(call('find_person', { name: '小王' })),
      writes('也找到了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const room = yield* begin({ allowed: [PEOPLE, ROOMS] })
        const { say, service, admin, permit, settled } = room
        yield* say('找一下小周', { ability: PEOPLE })
        expect(sent(provider.requests[1]!).whole).toContain('小周 of the archive')
        yield* service.withhold(admin, PEOPLE)
        const without = yield* say('谢谢')
        const masked = sent(provider.requests[2]!)
        expect(masked.whole).not.toContain('of the archive')
        expect(masked.said.join('\n')).toContain('"error":"unavailable"')
        // the reader keeps what they were shown
        expect(kindsIn(without)).toEqual(['user', 'step done', 'text', 'user', 'text'])
        const asked = yield* say('再找一下小王')
        yield* permit((asked.waiting as { messageId: string }).messageId, 'allow')
        yield* settled
        const back = sent(provider.requests[4]!).whole
        expect(back).toContain('小周 of the archive')
        expect(back).toContain('小王 of the archive')
      }),
    )
  })
})

describe.runIf(postgresAvailable)('a question', () => {
  const ask = (question: string, options: readonly string[] | undefined, id: string) =>
    call('ask_user', { question, ...(options ? { options } : {}) }, id)

  it('holds everything else back until it is answered', async () => {
    let booking = ''
    const provider = script(
      () =>
        calls(
          ask('改到哪天？', ['周五', '周六'], 'day'),
          ask('要通知谁？', undefined, 'who'),
          move(booking, '周五'),
        ),
      writes('明白。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, book, service, admin, id, settled, read } = yield* begin()
        booking = yield* book('二楼小会议室', '周四')
        const asked = yield* say('改期', { ability: ROOMS })
        expect(asked.turn).toMatchObject({ status: 'waiting' })
        expect(asked.waiting).toEqual({
          kind: 'questions',
          questions: [
            { callId: 'day', question: '改到哪天？', options: ['周五', '周六'] },
            { callId: 'who', question: '要通知谁？', options: [] },
          ],
        })
        expect(kindsIn(asked)).toEqual(['user'])

        const answer = (answers: readonly object[], more: object = {}) =>
          service.answer(
            admin,
            id,
            {
              key: randomUUID(),
              revision: asked.conversation.revision,
              answers: answers as never,
              ...more,
            },
            LOCALE,
          )
        const [day, who] = [
          { callId: 'day', option: 1 },
          { callId: 'who', text: '小周' },
        ]
        for (const bad of [
          [day],
          [day, day],
          [day, { callId: 'who' }],
          [{ callId: 'day', option: 7 }, who],
          [day, { callId: 'who', text: '  ' }],
        ])
          expect(yield* Effect.flip(answer(bad))).toMatchObject({ reason: 'invalid' })
        expect(yield* Effect.flip(answer([day, who], { revision: 1 }))).toMatchObject({
          reason: 'conflict',
        })
        expect(
          yield* Effect.flip(answer([day, { callId: 'who', text: '证件号 11010519491231002X' }])),
        ).toMatchObject({ _tag: 'ASSISTANT_SENSITIVE_INPUT' })
        const key = randomUUID()
        const both = yield* Effect.all(
          [
            answer([who, { ...day, text: '下午' }], { key }),
            answer([who, { ...day, text: '下午' }], { key }),
          ],
          { concurrency: 2 },
        )
        expect(both[0]).toEqual(both[1])
        const done = yield* settled
        expect(done.entries?.at(1)).toEqual({
          kind: 'answers',
          id: expect.any(String),
          pairs: [
            { question: '改到哪天？', answer: '周六\n下午' },
            { question: '要通知谁？', answer: '小周' },
          ],
        })
        expect(done.overview?.decisions).toEqual([
          { statement: '改到哪天？', evidence: '周六 下午' },
          { statement: '要通知谁？', evidence: '小周' },
        ])
        const told = sent(provider.requests[1]!).said.join('\n')
        expect(told).toContain('"error":"answer-required"')
        expect(told).toContain('{"note":"下午","choice":"周六"}')
        expect(provider.used).toBe(2)
        // answered: there is nothing left to answer
        expect(
          yield* Effect.flip(answer([day, who], { revision: (yield* read).conversation.revision })),
        ).toMatchObject({ reason: 'conflict' })
      }),
    )
  })

  it('is set aside when they write something else, and decides nothing', async () => {
    const provider = script(calls(ask('改到哪天？', ['周五'], 'day')), writes('好，先看会议室。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        yield* say('改期')
        const done = yield* say('先看看有哪些会议室')
        expect(kindsIn(done)).toEqual(['user', 'user', 'text'])
        expect(done.waiting).toBeNull()
        expect(done.overview?.decisions).toEqual([])
        const { said } = sent(provider.requests[1]!)
        expect(said.slice(-3)).toEqual([
          'assistant ask_user',
          'tool {"skipped":true}',
          'user 先看看有哪些会议室',
        ])
      }),
    )
  })
})
