import { randomUUID } from 'node:crypto'
import { Deferred, Effect, Fiber } from 'effect'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import {
  LOCALE,
  ROOMS,
  begin,
  call,
  calls,
  cardsIn,
  kindsIn,
  move,
  note,
  run,
  script,
  scripted,
  sent,
  waiting,
  writes,
  type Services,
} from './support/engine.ts'
import { behaviour, installWords } from './support/rooms.ts'

// What comes of a change that was submitted, when somebody decides on it
// (docs/architecture/assistant.md, 6.3).

beforeAll(installWords)

describe.runIf(postgresAvailable)('a change somebody decides on', () => {
  it('does nothing until its button is pressed, and then exactly once', async () => {
    let id = ''
    const provider = script(
      () => calls(move(id, '周五')),
      writes('会从周四改到周五。'),
      writes('只有这一个。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { card, view, stored, press, settled, audited, say } = yield* waiting(
          (made) => (id = made),
        )
        expect(view.turn).toMatchObject({ status: 'completed' })
        expect(card).toMatchObject({
          status: 'pending',
          operation: '调整预订时间',
          object: { type: 'booking', name: '二楼小会议室', version: '第 1 版' },
          note,
          undo: '可以再改回来',
          affects: null,
          choices: ['object', 'operation'],
          component: 'rooms/moved',
          card: { from: '周四', to: '周五' },
          detail: true,
          by: null,
          grant: null,
        })
        expect(yield* stored).toMatchObject({ time: '周四', revision: 1 })
        expect(yield* audited).toEqual([])
        // the model knows that nothing has happened yet
        expect(sent(provider.requests[1]!).said.at(-1)).toContain('"status":"pending"')
        // and nothing is offered beside something that waits
        expect(view.next).toEqual([])

        const both = yield* Effect.all([press(card.change, 'once'), press(card.change, 'once')], {
          concurrency: 2,
        })
        expect(both).toEqual([{ status: 'done' }, { status: 'done' }])
        const after = yield* settled
        expect(yield* stored).toMatchObject({ time: '周五', revision: 2 })
        // that was all they had asked for: the card says so, and no model is asked again
        expect(kindsIn(after)).toEqual(['user', 'change done', 'text'])
        expect(after.turn?.status).toBe('completed')
        // and what its ability says is worth doing now is offered, until they write again
        expect(after.next).toMatchObject([
          { ability: ROOMS, label: '明天下午哪间会议室有空？', hint: '查看空闲时间' },
        ])
        expect(provider.used).toBe(2)
        expect(cardsIn(after)[0]).toMatchObject({
          by: 'card',
          choices: [],
          object: { version: '第 2 版' },
        })
        expect(yield* press(card.change, 'decline')).toEqual({ status: 'done' })
        expect(yield* audited).toEqual([
          {
            ability: ROOMS,
            operation: `${ROOMS}.move`,
            change: card.change,
            object: { type: 'booking', id },
            version: '2',
            by: 'card',
            scope: null,
            result: 'done',
          },
        ])
        expect(after.overview?.results).toEqual([
          {
            operation: '调整预订时间',
            objects: [expect.objectContaining({ name: '二楼小会议室' })],
            note,
          },
        ])
        // it hears of it with the next thing they say, once
        expect((yield* say('还有别的预订吗？')).next).toEqual([])
        const { said } = sent(provider.requests[2]!)
        expect(said.at(-1)).toBe('user 还有别的预订吗？')
        expect(said.at(-2)).toContain(`"change":${card.change},`)
        expect(said.filter((line) => line.includes('"status":"done"'))).toHaveLength(1)
      }),
    )
  })

  it('is gone on from when they had asked for more, once and with what is left', async () => {
    let id = ''
    const remaining = '再告诉我还有哪些预订'
    const provider = script(
      () => calls(move(id, '周五', 1, { remaining })),
      writes('会从周四改到周五，之后告诉你还有哪些预订。'),
      writes('只有这一个。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { card, press, settled, stored } = yield* waiting((made) => (id = made))
        // what follows is between the assistant and the platform, and no part of what is done
        expect(card).not.toHaveProperty('remaining')
        yield* Effect.all([press(card.change, 'once'), press(card.change, 'once')], {
          concurrency: 2,
        })
        const after = yield* settled
        expect(yield* stored).toMatchObject({ time: '周五', revision: 2 })
        expect(kindsIn(after)).toEqual(['user', 'change done', 'text', 'text'])
        expect(provider.used).toBe(3)
        const told = sent(provider.requests[2]!).said
        expect(told.at(-1)).toContain(`"change":${card.change},`)
        expect(told.at(-1)).toContain(`"remaining":"${remaining}"`)
        expect(told.filter((line) => line.includes('"status":"done"'))).toHaveLength(1)
      }),
    )
  })

  it('makes something new, which the card names from then on', async () => {
    const provider = script(
      calls(call('book_room', { room: '三楼大会议室', time: '周一', note })),
      writes('请确认。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled, bookings } = yield* begin()
        const [card] = cardsIn(yield* say('订一间会议室', { ability: ROOMS }))
        expect(card).toMatchObject({
          object: { id: null, name: '三楼大会议室' },
          // there is no object yet that a permission could be kept to
          choices: ['operation'],
          facts: [
            { label: '时间', value: '周一' },
            { label: '座位', value: '8' },
          ],
          card: null,
          detail: false,
        })
        yield* press(card!.change, 'once')
        const made = yield* bookings
        expect(made).toMatchObject([{ time: '周一', revision: 1 }])
        expect(cardsIn(yield* settled)[0]).toMatchObject({
          status: 'done',
          object: { id: made[0]!.id, version: '第 1 版' },
        })
      }),
    )
  })

  it('can say on its card what was turned down before, and is done as the card has it', async () => {
    const room = '二楼小会议室'
    const provider = script(
      // the second of these is worked out before anybody knows of the first
      calls(
        call('book_room', { room, time: '周四', note }),
        call('book_room', { room, time: '周二', note }),
      ),
      calls(call('book_room', { room, time: '周五', note })),
      writes('周四已被占用，改为周五，请确认。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { book, say, press, settled, bookings } = yield* begin()
        yield* book(room, '周四')
        const cards = cardsIn(yield* say('订二楼小会议室，周四', { ability: ROOMS }))
        const times = [
          { label: '时间', value: '周二' },
          { label: '座位', value: '8' },
        ]
        expect(cards.map(({ facts }) => facts)).toEqual([
          times,
          [
            { label: '时间', value: '周五' },
            { label: '座位', value: '8' },
            { label: '原定时间', value: '周四' },
          ],
        ])
        // worked out again, each comes to the same, whatever has been said since
        for (const { change } of cards) yield* press(change, 'once')
        expect(cardsIn(yield* settled).map(({ status }) => status)).toEqual(['done', 'done'])
        expect((yield* bookings).map(({ time }) => time).toSorted()).toEqual(
          ['周二', '周五', '周四'].toSorted(),
        )
      }),
    )
  })

  it('is over when turned down, and is not brought up again unasked', async () => {
    let id = ''
    const provider = script(
      () => calls(move(id, '周五')),
      writes('请确认。'),
      () => calls(move(id, '周六')),
      writes('那就不改了。'),
      () => calls(call('ask_user', { question: '改到哪天？', options: ['周六', '周日'] }, 'ask')),
      () => calls(move(id, '周日')),
      writes('请确认。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, settled, say, audited, service, admin, read } = yield* waiting(
          (made) => (id = made),
        )
        const conversation = (yield* read).conversation.id
        expect(yield* press(card.change, 'decline')).toEqual({ status: 'declined' })
        // nothing to go on with: it is the person who says what comes next
        expect((yield* settled).turn?.status).toBe('completed')
        expect(provider.used).toBe(2)
        expect(yield* press(card.change, 'once')).toEqual({ status: 'declined' })
        expect(yield* stored).toMatchObject({ time: '周四', revision: 1 })
        expect((yield* audited).map(({ result }) => result)).toEqual(['declined'])

        // they wrote again, so the same thing may come up once more
        const again = yield* say('那周六呢？')
        expect(sent(provider.requests[2]!).whole).toContain('declined')
        expect(cardsIn(again).map(({ status }) => status)).toEqual(['declined', 'pending'])
        yield* press(cardsIn(again)[1]!.change, 'decline')
        // and so may it after they answered a question
        const asked = yield* say('再想想')
        expect(asked.waiting).toMatchObject({ kind: 'questions' })
        yield* service.answer(
          admin,
          conversation,
          {
            key: randomUUID(),
            revision: asked.conversation.revision,
            answers: [{ callId: 'ask', option: 1 }],
          },
          LOCALE,
        )
        expect(cardsIn(yield* settled).map(({ status }) => status)).toEqual([
          'declined',
          'declined',
          'pending',
        ])
      }),
    )
  })

  it('takes no second try in the same breath as the refusal', async () => {
    let id = ''
    const turnedDown = Deferred.makeUnsafe<void>()
    const provider = scripted(
      { hold: (index) => (index === 1 ? Deferred.await(turnedDown) : undefined) },
      () => calls(move(id, '周五')),
      // written before it could hear of it
      () => calls(move(id, '周六')),
      writes('明白，不改了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const room = yield* begin()
        id = yield* room.book('二楼小会议室', '周四')
        yield* room.post('改到周五', { ability: ROOMS })
        yield* provider.whenReceived(2)
        const [card] = cardsIn(yield* room.read)
        expect(yield* room.press(card!.change, 'decline')).toEqual({ status: 'declined' })
        yield* Deferred.succeed(turnedDown, undefined)
        const view = yield* room.settled
        expect(kindsIn(view)).toEqual(['user', 'change declined', 'text'])
        const last = sent(provider.requests[2]!)
        expect(last.whole).toContain('\\"error\\":\\"declined\\"')
        expect(last.said.at(-1)).toContain('"status":"declined"')
      }),
    )
  })

  it('is not done when it would no longer be what the card shows', async () => {
    let id = ''
    const provider = script(
      () => calls(move(id, '周五')),
      writes('请确认。'),
      writes('预订已经变了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, settled, save, audited } = yield* waiting(
          (made) => (id = made),
        )
        yield* save(id, '周三')
        expect(yield* press(card.change, 'once')).toEqual({ status: 'moved' })
        expect(yield* stored).toMatchObject({ time: '周三', revision: 2 })
        const view = yield* settled
        expect(kindsIn(view)).toEqual(['user', 'change moved', 'text', 'text'])
        // the model hears why, and may start over from what is there now
        expect(sent(provider.requests[2]!).said.at(-1)).toContain('"status":"moved"')
        expect((yield* audited).map(({ result, by }) => [result, by])).toEqual([['moved', 'card']])
      }),
    )
  })

  it('is not done when anything on the card is different by now', async () => {
    const provider = script(
      calls(call('book_room', { room: '三楼大会议室', time: '周一', note })),
      writes('请确认。'),
      writes('座位变了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled, bookings } = yield* begin()
        const [card] = cardsIn(yield* say('订一间会议室', { ability: ROOMS }))
        // it could be booked all the same, and that is not what they were shown
        behaviour.seats = 4
        expect(yield* press(card!.change, 'once')).toEqual({ status: 'moved' })
        expect(yield* bookings).toEqual([])
        expect(cardsIn(yield* settled)[0]).toMatchObject({ status: 'moved' })
      }),
    )
  })

  it('is not done when its ability was closed while it was worked out', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, change, audited } = yield* waiting((made) => (id = made))
        behaviour.meanwhile = change({ kind: 'close', capabilities: [ROOMS] }).pipe(Effect.orDie)
        expect(yield* press(card.change, 'once')).toEqual({ status: 'expired' })
        expect(yield* stored).toMatchObject({ time: '周四', revision: 1 })
        expect(yield* audited).toEqual([])
      }),
    )
  })

  it('is not done when the permission to do it went while it was worked out', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press } = yield* waiting((made) => (id = made))
        const context = yield* Effect.context<Services>()
        behaviour.meanwhile = Effect.provide(
          runSql(sql`delete from role_permissions where permission_id in
            (select id from permissions where code = 'llm.tenant.manage')`),
          context,
        ).pipe(Effect.asVoid)
        expect(yield* press(card.change, 'once')).toEqual({ status: 'expired' })
        expect(yield* stored).toMatchObject({ time: '周四', revision: 1 })
      }),
    )
  })

  it('is done already when somebody saved exactly that on its page', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, check, settled, save, audited } = yield* waiting(
          (made) => (id = made),
        )
        expect(yield* check(card.change)).toEqual({ status: 'pending' })
        yield* save(id, '周五')
        expect(yield* check(card.change)).toEqual({ status: 'done' })
        expect(yield* press(card.change, 'once')).toEqual({ status: 'done' })
        expect(yield* stored).toMatchObject({ time: '周五', revision: 2 })
        expect(cardsIn(yield* settled)[0]).toMatchObject({ status: 'done', by: 'page' })
        expect(provider.used).toBe(2)
        expect((yield* audited).map(({ result, by }) => [result, by])).toEqual([['done', 'page']])
      }),
    )
  })

  it('finds out for itself that it was done on the page', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, settled, save } = yield* waiting((made) => (id = made))
        yield* save(id, '周五')
        expect(yield* press(card.change, 'once')).toEqual({ status: 'done' })
        expect(yield* stored).toMatchObject({ time: '周五', revision: 2 })
        expect(cardsIn(yield* settled)[0]).toMatchObject({ by: 'page' })
      }),
    )
  })

  it('is set aside when they saved something of their own, with nobody to go on', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { card, check, settled, save, audited } = yield* waiting((made) => (id = made))
        yield* save(id, '周日')
        expect(yield* check(card.change)).toEqual({ status: 'moved' })
        expect((yield* settled).turn?.status).toBe('completed')
        expect(provider.used).toBe(2)
        expect(yield* audited).toEqual([])
      }),
    )
  })

  it('has nothing for a page to ask about where none is said to do it', async () => {
    let id = ''
    const provider = script(
      () => calls(call('release_booking', { id, revision: 1, note })),
      writes('请确认。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { card, check } = yield* waiting((made) => (id = made))
        expect(yield* Effect.flip(check(card.change))).toMatchObject({ reason: 'invalid' })
        expect(yield* Effect.flip(check(999))).toMatchObject({ reason: 'missing' })
      }),
    )
  })

  it('stays as it is while the business is busy, and nothing is kept of the click', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, read, settled, audited } = yield* waiting(
          (made) => (id = made),
        )
        behaviour.busy = true
        expect(yield* Effect.flip(press(card.change, 'operation'))).toMatchObject({
          reason: 'later',
        })
        const still = cardsIn(yield* read)[0]
        expect(still).toMatchObject({ status: 'pending', grant: null, by: null })
        expect(yield* audited).toEqual([])
        behaviour.busy = false
        expect(yield* press(card.change, 'once')).toEqual({ status: 'done' })
        expect(yield* stored).toMatchObject({ time: '周五' })
        expect((yield* settled).turn?.status).toBe('completed')
      }),
    )
  })

  it('leaves nothing behind when the business breaks after it has written', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, read, audited } = yield* waiting((made) => (id = made))
        behaviour.breaks = true
        expect((yield* Effect.exit(press(card.change, 'once')))._tag).toBe('Failure')
        expect(yield* stored).toMatchObject({ time: '周四', revision: 1 })
        expect(cardsIn(yield* read)[0]).toMatchObject({ status: 'pending' })
        expect(yield* audited).toEqual([])
        behaviour.breaks = false
        expect(yield* press(card.change, 'once')).toEqual({ status: 'done' })
      }),
    )
  })

  it('keeps the reason and nothing else when the business says no after all', async () => {
    let id = ''
    const provider = script(
      () => calls(move(id, '周五')),
      writes('请确认。'),
      writes('这个时间被占用了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, settled, audited } = yield* waiting((made) => (id = made))
        behaviour.refuses = 'taken'
        expect(yield* press(card.change, 'once')).toEqual({ status: 'failed' })
        expect(yield* stored).toMatchObject({ time: '周四', revision: 1 })
        expect(cardsIn(yield* settled)[0]).toMatchObject({
          status: 'failed',
          outcome: '这个时间已被占用',
        })
        expect(sent(provider.requests[2]!).said.at(-1)).toContain('"error":"taken"')
        expect((yield* audited).map(({ result }) => result)).toEqual(['failed'])
      }),
    )
  })

  it('goes through to its end when the page is closed on the click', async () => {
    let id = ''
    const provider = script(
      () => calls(move(id, '周五', 1, { remaining: '再看看别的' })),
      writes('请确认。'),
      writes('已改好，没有别的了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, settled } = yield* waiting((made) => (id = made))
        const request = yield* Effect.forkChild(press(card.change, 'once'))
        yield* Effect.sleep(1)
        yield* Fiber.interrupt(request)
        for (let i = 0; i < 200 && provider.used < 3; i++) yield* Effect.sleep(5)
        expect(yield* stored).toMatchObject({ time: '周五', revision: 2 })
        const view = yield* settled
        expect(kindsIn(view)).toEqual(['user', 'change done', 'text', 'text'])
        expect(view.turn?.status).toBe('completed')
      }),
    )
  })

  it('belongs to one person, who may still use the ability', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { card, stored, press, read, colleague, reader, within, admin } = yield* waiting(
          (made) => (id = made),
        )
        const conversation = (yield* read).conversation.id
        for (const as of [colleague, reader])
          expect(
            yield* Effect.flip(within(conversation, as).press(card.change, 'once')),
          ).toMatchObject({ reason: 'missing' })
        yield* runSql(sql`delete from role_permissions where permission_id in
          (select id from permissions where code = 'llm.tenant.manage')`)
        expect(cardsIn(yield* read)[0]).toMatchObject({ status: 'expired', choices: [] })
        expect(yield* press(card.change, 'once')).toEqual({ status: 'expired' })
        expect(yield* stored).toMatchObject({ time: '周四' })
        yield* runSql(sql`delete from role_grants where user_id = ${admin.userId}`)
        expect(yield* Effect.flip(press(card.change, 'once'))).toMatchObject({
          _tag: 'ACCESS_DENIED',
        })
      }),
    )
  })
})
