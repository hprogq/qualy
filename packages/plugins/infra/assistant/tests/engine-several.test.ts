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
          { object: { name: SMALL, id: expect.any(String) }, outcome: '第 1 版', state: 'done' },
          { object: { name: LARGE, id: null }, outcome: null, state: 'left' },
          { object: { name: CORNER, id: expect.any(String) }, state: 'done' },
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
          { status: 'done', by: 'grant', lines: [{ state: 'done' }, { state: 'done' }] },
        ])
        expect((yield* bookings).map(({ time }) => time).toSorted()).toEqual([
          '周一',
          '周三',
          '周五',
        ])
      }),
    )
  })

  it('may be decided on one by one, while the others go on waiting', async () => {
    const provider = script(all(), writes('会订三间会议室。'), writes('走廊会议角还没有定。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, pressOne, closer, settled, bookings, audited } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        const { change } = card!
        expect(card).toMatchObject({
          apart: true,
          words: {
            allow: ['预订 1 间', '预订 2 间', '预订 3 间'],
            decline: '不预订',
            done: '已预订',
            left: '未预订',
          },
          lines: [
            { state: 'waiting', detail: true },
            { state: 'waiting', detail: true },
            { state: 'waiting', detail: true },
          ],
        })
        expect(yield* closer(change, 2)).toEqual({ detail: { seats: 8, found: null } })
        expect(yield* closer(change, 4)).toEqual({ detail: null })

        // the second first; what is left of the card waits as it did
        expect(yield* pressOne(change, 2)).toEqual({ status: 'pending' })
        expect((yield* bookings).map(({ time }) => time)).toEqual(['周二'])
        // pressed once more, in another window say, it is not booked again
        expect(yield* pressOne(change, 2)).toEqual({ status: 'pending' })
        expect(yield* bookings).toHaveLength(1)
        expect(yield* pressOne(change, 1, 'decline')).toEqual({ status: 'pending' })
        const between = yield* settled
        expect(cardsIn(between)[0]).toMatchObject({
          status: 'pending',
          by: null,
          lines: [
            { object: { id: null }, state: 'left' },
            { object: { id: expect.any(String) }, outcome: '第 1 版', state: 'done' },
            { object: { id: null }, state: 'waiting' },
          ],
        })
        expect(between.overview?.results).toMatchObject([{ objects: [{ name: LARGE }] }])

        // asked something in between, it knows what was decided and what was not
        yield* say('还剩哪间？')
        const told = sent(provider.requests.at(-1)!).said.at(-2)
        for (const part of [
          '"status":"pending"',
          `"stillWaiting":["${CORNER}"]`,
          `"leftOutByThePerson":["${SMALL}"]`,
          `"name":"${LARGE}"`,
        ])
          expect(told).toContain(part)

        expect(yield* pressOne(change, 3)).toEqual({ status: 'done' })
        expect(cardsIn(yield* settled)[0]).toMatchObject({
          status: 'done',
          by: 'card',
          lines: [{ state: 'left' }, { state: 'done' }, { state: 'done' }],
        })
        expect(
          (yield* audited).map(({ result, object }) => [
            result,
            (object as { readonly id: string | null }).id !== null,
          ]),
        ).toEqual([
          ['done', true],
          ['declined', false],
          ['done', true],
        ])
      }),
    )
  })

  it('is spoken of as what it is by whoever has one of them open', async () => {
    const provider = script(
      all(),
      writes('会订三间会议室。'),
      writes('改好了。'),
      writes('您说的是哪一间？'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        const { change } = card!
        const open = (id: string) => ({
          page: { id: 'rooms/booking', params: { bookingId: id } },
        })
        const { entries } = yield* say('这间改到下午', open(`~${String(change)}.2`))
        const mine = entries!.findLast((entry) => entry.kind === 'user')
        expect(mine).toMatchObject({ on: [{ icon: 'calendar-clock', name: LARGE }] })
        const told = sent(provider.requests.at(-1)!).said.at(-1)
        expect(told).toContain(`"proposed":{"type":"booking","name":"${LARGE}","change":${change}`)
        // a name nothing is proposed under is no thing at all
        const after = yield* say('那这间呢', open('~99.1'))
        expect(after.entries!.findLast((entry) => entry.kind === 'user')).toMatchObject({
          on: [{ name: 'Booking' }],
        })
      }),
    )
  })

  it('has one that cannot be done go on waiting, and says why', async () => {
    const provider = script(all(), writes('会订三间会议室。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, pressOne, settled, bookings } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        const { change } = card!
        behaviour.refusesRoom = LARGE
        expect(yield* pressOne(change, 2)).toEqual({ status: 'pending', why: '这个时间已被占用' })
        // what another card would show by now is not what was read on this one
        behaviour.seats = 12
        expect(yield* pressOne(change, 1)).toMatchObject({ status: 'pending' })
        behaviour.seats = 8
        expect(yield* bookings).toEqual([])
        expect(cardsIn(yield* settled)[0]).toMatchObject({
          status: 'pending',
          lines: [{ state: 'waiting' }, { state: 'waiting' }, { state: 'waiting' }],
        })
        // a number that is none of its lines, or what only holds for all of them
        for (const wrong of [press(change, 'once', [4]), press(change, 'object')])
          expect(yield* Effect.flip(wrong)).toMatchObject({ reason: 'invalid' })
        // the others are not held up by it
        behaviour.refusesRoom = undefined
        expect(yield* pressOne(change, 1)).toMatchObject({ status: 'pending' })
        expect(yield* press(change, 'once', [2])).toEqual({ status: 'done' })
        expect((yield* bookings).map(({ time }) => time)).toEqual(['周一', '周三'])
      }),
    )
  })

  it('takes one that was made on its page, where it is one that could be made of it', async () => {
    const provider = script(all({}, rooms.slice(0, 2)), writes('会订两间会议室。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, made, settled, book } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        const { change } = card!
        // its reader wanted another time, and booked it so themselves
        const mine = yield* book(SMALL, '周一下午')
        expect(yield* Effect.flip(made(change, 2, mine))).toMatchObject({
          reason: 'invalid',
        })
        expect(yield* made(change, 1, mine)).toEqual({
          status: 'pending',
        })
        expect(cardsIn(yield* settled)[0]).toMatchObject({
          status: 'pending',
          lines: [{ object: { id: mine }, state: 'done' }, { state: 'waiting' }],
        })
        // the last one turned down: it was done all the same, for the other
        expect(yield* press(change, 'decline')).toEqual({ status: 'done' })
        expect(cardsIn(yield* settled)[0]).toMatchObject({
          status: 'done',
          lines: [{ state: 'done' }, { state: 'left' }],
        })
      }),
    )
  })

  it('is turned down whole where each of them was', async () => {
    const provider = script(all({}, rooms.slice(0, 2)), writes('会订两间会议室。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, pressOne, settled } = yield* begin()
        const [card] = cardsIn(yield* say(asked, { ability: ROOMS }))
        expect(yield* pressOne(card!.change, 1, 'decline')).toMatchObject({ status: 'pending' })
        expect(yield* pressOne(card!.change, 2, 'decline')).toMatchObject({ status: 'declined' })
        expect(cardsIn(yield* settled)[0]).toMatchObject({ status: 'declined' })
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
