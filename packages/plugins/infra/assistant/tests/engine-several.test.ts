import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable } from '@qualy/plugin-database/testkit'
import {
  ROOMS,
  begin,
  call,
  calls,
  cardsIn,
  kindsIn,
  note,
  run,
  script,
  sent,
  writes,
} from './support/engine.ts'
import { behaviour, installWords } from './support/rooms.ts'

// One card about several things (docs/architecture/assistant.md, 6.5): each
// may be left out, and the rest are done together or not at all.

beforeAll(installWords)

const SMALL = '二楼小会议室'
const LARGE = '三楼大会议室'
const CORNER = '走廊会议角'
const rooms = [
  { room: SMALL, time: '周一', words: '周一上午订二楼' },
  { room: LARGE, time: '周二', words: '周二随便哪间' },
  { room: CORNER, time: '周三' },
]
const all = (more: object = {}, wanted: readonly object[] = rooms) =>
  calls(call('book_rooms', { rooms: wanted, note, ...more }))
const asked = '周一上午，订二楼；其他时间你来定'

describe.runIf(postgresAvailable)('a change of several things', () => {
  it('is one card, and does what was left on it', async () => {
    const provider = script(all(), writes('会订三间会议室。'), writes('好的。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled, bookings, audited } = yield* begin()
        const [card, ...others] = cardsIn(yield* say(asked, { ability: ROOMS }))
        expect(others).toEqual([])
        expect(card).toMatchObject({
          status: 'pending',
          operation: '预订会议室',
          note,
          choices: ['operation'],
          lines: [
            // what they were asked for in is as the person wrote it, or is not said
            {
              object: { name: SMALL, id: null },
              card: { time: '周一', words: '周一上午，订二楼' },
            },
            { object: { name: LARGE }, card: { time: '周二', words: null } },
            { object: { name: CORNER }, card: { time: '周三', words: null } },
          ],
        })
        expect(yield* bookings).toEqual([])

        expect(yield* press(card!.change, 'once', [2])).toEqual({ status: 'done' })
        expect((yield* bookings).map(({ time }) => time)).toEqual(['周一', '周三'])
        const [after] = cardsIn(yield* settled)
        expect(after!.lines).toMatchObject([
          { object: { name: SMALL, id: expect.any(String) }, outcome: '第 1 版', left: false },
          { object: { name: LARGE, id: null }, outcome: null, left: true },
          { object: { name: CORNER, id: expect.any(String) }, left: false },
        ])
        const made = after!.lines.flatMap(({ object }) => object.id ?? [])
        // one line in the audit trail for each that was made, and one for those that were not
        const trail = yield* audited
        expect(trail.map(({ result, object }) => [result, object])).toEqual([
          ['done', { type: 'booking', id: made[0] }],
          ['done', { type: 'booking', id: made[1] }],
          ['declined', { type: 'booking', id: null }],
        ])
        expect((yield* settled).overview?.results).toMatchObject([
          { objects: [{ name: SMALL }, { name: CORNER }], note },
        ])

        yield* say('谢谢')
        const told = sent(provider.requests.at(-1)!).said.at(-2)
        expect(told).toContain('"status":"done"')
        expect(told).toContain(`"leftOutByThePerson":["${LARGE}"]`)
        for (const name of [SMALL, CORNER]) expect(told).toContain(`"name":"${name}"`)
      }),
    )
  })

  it('takes nobody at a line that is not there, and is not done for nothing', async () => {
    const provider = script(all(), writes('会订三间会议室。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled, bookings } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        for (const out of [[1, 2, 3], [0], [4]])
          expect(yield* Effect.flip(press(card!.change, 'once', out))).toMatchObject({
            reason: 'invalid',
          })
        // one of several is not something that could be allowed from now on
        expect(yield* Effect.flip(press(card!.change, 'object'))).toMatchObject({
          reason: 'invalid',
        })
        expect(cardsIn(yield* settled)[0]).toMatchObject({ status: 'pending' })
        expect(yield* bookings).toEqual([])
      }),
    )
  })

  it('is done for all or for none, and says which was in the way', async () => {
    const provider = script(
      all(),
      writes('会订三间会议室。'),
      all({}, rooms.slice(0, 2)),
      writes('走廊会议角订不到，另外两间还在等你确认。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled, bookings, audited } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        behaviour.refusesRoom = CORNER
        expect(yield* press(card!.change, 'once')).toEqual({ status: 'failed' })
        expect(yield* bookings).toEqual([])
        const view = yield* settled
        expect(cardsIn(view)[0]).toMatchObject({
          status: 'failed',
          outcome: null,
          lines: [{ outcome: null }, { outcome: null }, { outcome: '这个时间已被占用' }],
        })
        expect(yield* audited).toMatchObject([
          { result: 'failed', object: { type: 'booking', id: null } },
        ])
        // it goes on by itself, told which one it was
        const told = sent(provider.requests[2]!).said.at(-1)
        for (const part of ['"error":"taken"', `"object":"${CORNER}"`]) expect(told).toContain(part)
        expect(kindsIn(view)).toEqual(['user', 'change failed', 'text', 'change pending', 'text'])
      }),
    )
  })

  it('is not brought up again for what was left out, until they speak of it', async () => {
    const [small, large] = rooms
    const provider = script(
      all({ remaining: '再看看别的' }),
      writes('会订三间会议室。'),
      all({}, [large!]),
      all({}, [{ ...small!, time: '周四' }, large!]),
      writes('好的，就订这两间。'),
      all({}, [large!]),
      writes('会再订三楼。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        yield* press(card!.change, 'once', [2])
        expect(kindsIn(yield* settled)).toEqual(['user', 'change done', 'text', 'text'])
        const answers = provider.requests.slice(3, 5).map((one) => sent(one).said.at(-1))
        expect(answers[0]).toContain('"error":"declined"')
        expect(answers[1]).toContain(`"details":{"objects":["${LARGE}"]}`)
        expect(cardsIn(yield* say('三楼也订上吧'))).toMatchObject([
          { status: 'done' },
          { status: 'pending', lines: [{ object: { name: LARGE } }] },
        ])
      }),
    )
  })

  it('goes on without asking where that was allowed, with all of it on its card', async () => {
    const provider = script(
      all({}, rooms.slice(0, 2)),
      writes('会订两间会议室。'),
      all({}, [rooms[2]!, { room: SMALL, time: '周五' }]),
      writes('又订了两间。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, bookings } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        yield* press(card!.change, 'operation', [2])
        const view = yield* say('再订两间')
        expect(cardsIn(view)).toMatchObject([
          { status: 'done', grant: 'operation' },
          { status: 'done', by: 'grant', lines: [{ left: false }, { left: false }] },
        ])
        expect((yield* bookings).map(({ time }) => time).toSorted()).toEqual([
          '周一',
          '周三',
          '周五',
        ])
      }),
    )
  })

  it('has nothing to decide on where there is nothing on it', async () => {
    const provider = script(all({}, []), writes('没有要订的。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        expect(kindsIn(yield* say(asked, { ability: ROOMS }))).toEqual([
          'user',
          'step done',
          'text',
        ])
      }),
    )
  })
})
