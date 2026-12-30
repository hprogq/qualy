import { Effect } from 'effect'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { literal } from '@qualy/text'
import {
  ROOMS,
  begin,
  call,
  calls,
  cardsIn,
  changesIn,
  join,
  kindsIn,
  layerOf,
  move,
  note,
  onDatabase,
  run,
  script,
  sent,
  waiting,
  writes,
} from './support/engine.ts'
import { peopleTools } from './support/people.ts'
import { behaviour, installWords, roomTools } from './support/rooms.ts'
import { abilityIn } from '../src/testkit.ts'

// What becomes of a change without anybody deciding on it there and then: what
// may go on by itself, what lapses, and what takes the place of what
// (docs/architecture/assistant.md, 6.2 and 6.4).

beforeAll(installWords)

describe.runIf(postgresAvailable)('what may go on without asking', () => {
  it('holds for one object or for all of them, until it is taken back', async () => {
    const ids: string[] = []
    const provider = script(
      () => calls(move(ids[0]!, '周五')),
      writes('请确认。'),
      // the same one again, and another
      () => calls(move(ids[0]!, '周六', 2), move(ids[1]!, '周六')),
      writes('一个已改好，另一个等您确认。'),
      () => calls(move(ids[1]!, '周日', 2)),
      writes('已改到周日。'),
      () => calls(move(ids[0]!, '周一', 3)),
      writes('请确认。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const room = yield* begin()
        const { say, press, settled, booking, read, audited, service, admin, id } = room
        ids.push(yield* room.book('二楼小会议室', '周四'), yield* room.book('三楼大会议室', '周四'))
        const [first] = cardsIn(yield* say('改到周五', { ability: ROOMS }))
        yield* press(first!.change, 'object')
        const allowed = yield* settled
        expect(cardsIn(allowed)[0]).toMatchObject({ status: 'done', by: 'card', grant: 'object' })
        expect(allowed.overview?.grants).toEqual([
          { change: first!.change, operation: '调整预订时间', object: '二楼小会议室' },
        ])

        const mixed = yield* say('两个都改到周六')
        // the one that went through by itself says which card let it, to be taken back there
        expect(cardsIn(mixed).map(({ status, by, under }) => [status, by, under])).toEqual([
          ['done', 'card', null],
          ['done', 'grant', first!.change],
          ['pending', null, null],
        ])
        expect(yield* booking(ids[0]!)).toMatchObject({ time: '周六', revision: 3 })
        expect(yield* booking(ids[1]!)).toMatchObject({ time: '周四', revision: 1 })
        // it is told what happened, and never that nobody was asked
        const told = sent(provider.requests[3]!).whole
        expect(told).toContain('\\"status\\":\\"done\\"')
        expect(told).not.toMatch(/grant|without asking|始终允许/)

        yield* press(cardsIn(mixed)[2]!.change, 'operation')
        const both = yield* settled
        expect(both.overview?.grants.map(({ object }) => object)).toEqual(['二楼小会议室', null])
        yield* say('第二个再改到周日')
        expect(yield* booking(ids[1]!)).toMatchObject({ time: '周日', revision: 3 })

        for (const { change } of both.overview!.grants) {
          yield* service.revokeGrant(admin, id, change)
          // pressed twice, it is taken back once
          yield* service.revokeGrant(admin, id, change)
        }
        const after = yield* read
        expect(after.overview?.grants).toEqual([])
        expect(cardsIn(after).map(({ under }) => under)).toEqual([null, null, null, null])
        const asked = yield* say('第一个改到周一')
        expect(cardsIn(asked).at(-1)).toMatchObject({ status: 'pending' })
        expect(yield* booking(ids[0]!)).toMatchObject({ time: '周六', revision: 3 })
        expect((yield* audited).map(({ result, by, scope }) => [result, by, scope])).toEqual([
          ['done', 'card', null],
          ['granted', 'card', 'object'],
          ['done', 'grant', null],
          ['done', 'card', null],
          ['granted', 'card', 'operation'],
          ['done', 'grant', null],
          ['revoked', 'card', 'object'],
          ['revoked', 'card', 'operation'],
        ])
        expect(yield* Effect.flip(service.revokeGrant(admin, id, 1))).toMatchObject({
          reason: 'missing',
        })
      }),
    )
  })

  it('is never offered, nor taken, for what cannot be undone or reaches others', async () => {
    let id = ''
    const provider = script(
      () =>
        calls(
          call('release_booking', { id, revision: 1, note }),
          call('invite_guests', { id, revision: 1, guests: ['小周'], note }),
        ),
      writes('请确认。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { view, stored, press, audited } = yield* waiting((made) => (id = made))
        const cards = cardsIn(view)
        expect(cards).toMatchObject([
          { operation: '取消预订', undo: null, affects: null, choices: [] },
          { operation: '邀请参会人', undo: '可以撤回邀请', affects: '会影响其他人', choices: [] },
        ])
        for (const { change } of cards)
          for (const scope of ['object', 'operation'] as const)
            expect(yield* Effect.flip(press(change, scope))).toMatchObject({ reason: 'invalid' })
        expect(yield* stored).toMatchObject({ guests: [], revision: 1 })
        expect(yield* audited).toEqual([])
      }),
    )
  })

  it('asks after all when it is taken back before anything was done', async () => {
    const ids: string[] = []
    const provider = script(
      () => calls(move(ids[0]!, '周五')),
      writes('请确认。'),
      () => calls(move(ids[1]!, '周五')),
      writes('请确认。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled, book, booking } = yield* begin()
        ids.push(yield* book('二楼小会议室', '周四'), yield* book('三楼大会议室', '周四'))
        const [first] = cardsIn(yield* say('改到周五', { ability: ROOMS }))
        yield* press(first!.change, 'operation')
        yield* settled
        // the moment between a submission and what it lets through, made to last
        yield* runSql(sql`create function test_take_back() returns trigger language plpgsql as $$
          begin
            update assistant_messages
              set artifact = jsonb_set(artifact, '{change,grant,revokedAt}', '"now"')
              where conversation_id = new.conversation_id
                and artifact #> '{change,grant}' is not null;
            return null;
          end $$`)
        yield* runSql(sql`create trigger test_take_back after insert on assistant_messages
          for each row when (new.status = 'pending') execute function test_take_back()`)
        const view = yield* say('另一个也改')
        expect(cardsIn(view)[1]).toMatchObject({ status: 'pending', by: null })
        expect(yield* booking(ids[1]!)).toMatchObject({ time: '周四', revision: 1 })
      }),
    )
  })

  it('says so like any other when what it let through was refused', async () => {
    const ids: string[] = []
    const provider = script(
      () => calls(move(ids[0]!, '周五')),
      writes('请确认。'),
      () => {
        behaviour.refuses = 'taken'
        return calls(move(ids[1]!, '周五'))
      },
      writes('那个时间被占用了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled, book, booking } = yield* begin()
        ids.push(yield* book('二楼小会议室', '周四'), yield* book('三楼大会议室', '周四'))
        const [first] = cardsIn(yield* say('改到周五', { ability: ROOMS }))
        yield* press(first!.change, 'operation')
        yield* settled
        const view = yield* say('另一个也改')
        expect(cardsIn(view)[1]).toMatchObject({ status: 'failed', by: 'grant' })
        expect(yield* booking(ids[1]!)).toMatchObject({ time: '周四', revision: 1 })
        expect(sent(provider.requests[3]!).said.at(-1)).toContain('taken')
      }),
    )
  })
})

describe.runIf(postgresAvailable)('what is over without anybody deciding', () => {
  it.each(['close', 'withhold', 'disable'] as const)(
    'lapses for good on %s, with what it let go on',
    async (how) => {
      const ids: string[] = []
      const provider = script(
        () => calls(move(ids[0]!, '周五')),
        writes('请确认。'),
        () => calls(call('release_booking', { id: ids[1], revision: 1, note })),
        writes('请确认。'),
        () => calls(move(ids[0]!, '周六', 2)),
        writes('请确认。'),
      )
      await run(
        provider,
        Effect.gen(function* () {
          const room = yield* begin()
          const { say, press, settled, book, booking, change, read, service, admin, allow } = room
          ids.push(yield* book('二楼小会议室', '周四'), yield* book('三楼大会议室', '周四'))
          const [first] = cardsIn(yield* say('改到周五', { ability: ROOMS }))
          yield* press(first!.change, 'operation')
          yield* settled
          const before = yield* say('取消另一个')
          expect(before.overview?.grants).toHaveLength(1)
          const [, release] = cardsIn(before)
          expect(release).toMatchObject({ status: 'pending' })
          // what a colleague does with their own word is no matter of theirs
          yield* service.withhold(room.colleague, ROOMS)
          expect((yield* read).conversation).toEqual(before.conversation)
          expect(cardsIn(yield* read)).toEqual(cardsIn(before))

          if (how === 'close') {
            yield* change({ kind: 'close', capabilities: [ROOMS] })
            yield* change({ kind: 'open', capabilities: [ROOMS] })
          } else if (how === 'withhold') {
            yield* service.withhold(admin, ROOMS)
            yield* allow(ROOMS)
          } else {
            yield* change({ kind: 'disable' })
            expect(yield* Effect.flip(read)).toMatchObject({ reason: 'unavailable' })
            yield* change({ kind: 'enable', capabilities: [ROOMS] })
          }
          const after = yield* read
          // it is all as it was, and still over: whoever reads it is shown that it moved on
          expect(after.conversation.revision).toBeGreaterThan(before.conversation.revision)
          expect(cardsIn(after)).toMatchObject([{ grant: null }, { status: 'expired' }])
          expect(after.overview?.grants).toEqual([])
          expect(yield* press(release!.change, 'once')).toEqual({ status: 'expired' })
          expect(yield* booking(ids[1]!)).toBeDefined()
          // and is asked about again
          expect(cardsIn(yield* say('第一个改到周六')).at(-1)).toMatchObject({ status: 'pending' })
          expect(sent(provider.requests[4]!).whole).toContain('\\"status\\":\\"expired\\"')
        }),
      )
    },
  )

  it('lapses when its ability comes to have other terms', async () => {
    let id = ''
    const provider = script(() => calls(move(id, '周五')), writes('请确认。'))
    await onDatabase(async (url) => {
      const { ability, ...rest } = abilityIn(roomTools)
      const { declaration } = ability
      const guests = { id: 'rooms.guests', label: literal('Guests'), class: 'synthetic' as const }
      const abilities = [
        {
          ...rest,
          ability: {
            ...ability,
            declaration: { ...declaration, data: [...declaration.data, guests] },
          },
        },
        abilityIn(peopleTools),
      ]
      const people = await Effect.runPromise(
        Effect.gen(function* () {
          const room = yield* waiting((made) => (id = made))
          return { ...room, stored: undefined }
        }).pipe(Effect.provide(layerOf(url, provider))),
      )
      await Effect.runPromise(
        Effect.gen(function* () {
          const { within, change, allow, booking } = yield* join(people)
          const { read, press } = within(people.id)
          // paused until an administrator has confirmed the new terms
          expect(cardsIn(yield* read)[0]).toMatchObject({ status: 'expired' })
          yield* change({ kind: 'reconfirm', capabilities: [ROOMS] })
          yield* allow(ROOMS)
          // allowed again, and still not what was shown
          expect(cardsIn(yield* read)[0]).toMatchObject({ status: 'expired', choices: [] })
          // there is nothing left to turn down, either
          expect(yield* press(people.card.change, 'decline')).toEqual({ status: 'expired' })
          expect(yield* press(people.card.change, 'once')).toEqual({ status: 'expired' })
          expect(yield* booking(id)).toMatchObject({ time: '周四' })
        }).pipe(Effect.provide(layerOf(url, script(), abilities))),
      )
    })
  })

  it('still waits after a restart, and the assistant goes on from there', async () => {
    let id = ''
    await onDatabase(async (url) => {
      const people = await Effect.runPromise(
        Effect.gen(function* () {
          const room = yield* waiting((made) => (id = made))
          return { ...room, stored: undefined }
        }).pipe(
          Effect.provide(
            layerOf(
              url,
              script(
                () => calls(move(id, '周五', 1, { remaining: '再看看别的' })),
                writes('请确认。'),
              ),
            ),
          ),
        ),
      )
      const provider = script(writes('已改到周五，没有别的了。'))
      await Effect.runPromise(
        Effect.gen(function* () {
          const { within, booking } = yield* join(people)
          const { press, settled } = within(people.id)
          expect(yield* press(people.card.change, 'once')).toEqual({ status: 'done' })
          const view = yield* settled
          expect(kindsIn(view)).toEqual(['user', 'change done', 'text', 'text'])
          expect(yield* booking(id)).toMatchObject({ time: '周五' })
        }).pipe(Effect.provide(layerOf(url, provider))),
      )
    })
  })
})

describe.runIf(postgresAvailable)('one card in the place of another', () => {
  it('is no other card where it says the same, however often it is handed in', async () => {
    let id = ''
    const provider = script(
      () => calls(move(id, '周五')),
      (request) => calls(move(id, '周五', 1, { replaces: changesIn(request).at(-1) })),
      (request) => calls(move(id, '周五', 1, { replaces: changesIn(request).at(-1) })),
      (request) => calls(move(id, '周五', 1, { replaces: changesIn(request).at(-1) })),
      // it was told nothing new twice, and has the last word
      writes('请确认。'),
      // with more to do once it is done it is another request
      () => calls(move(id, '周五', 1, { remaining: '再订一间大会议室' })),
      writes('确认后继续预订。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { card, view, say } = yield* waiting((made) => (id = made))
        expect(cardsIn(view).map(({ change, status }) => [change, status])).toEqual([
          [card.change, 'pending'],
        ])
        expect(provider.used).toBe(5)
        expect(sent(provider.requests[2]!).said.at(-1)).toContain('"unchanged":true')
        expect(sent(provider.requests[2]!).said.at(-1)).toContain(`"change":${card.change}`)
        const after = yield* say('之后再订一间大会议室')
        expect(cardsIn(after).map(({ status }) => status)).toEqual(['replaced', 'pending'])
      }),
    )
  })

  it('keeps the newest for the same thing, by its object or by the number it names', async () => {
    let id = ''
    const newBooking = (time: string, more: object = {}) =>
      call('book_room', { room: '三楼大会议室', time, note, ...more })
    const provider = script(
      () => calls(move(id, '周五'), newBooking('周一')),
      (request) =>
        calls(move(id, '周六'), newBooking('周二', { replaces: changesIn(request).at(-1) })),
      (request) => calls(newBooking('周三', { replaces: changesIn(request)[0] })),
      writes('请确认。'),
      (request) => calls(call('withdraw_change', { change: Math.max(...changesIn(request)) })),
      (request) => calls(call('withdraw_change', { change: Math.max(...changesIn(request)) })),
      writes('已撤回。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { view, say, press, bookings } = yield* waiting((made) => (id = made))
        expect(cardsIn(view).map(({ status, facts }) => [status, facts[0]?.value])).toEqual([
          ['replaced', undefined],
          ['replaced', '周一'],
          ['pending', undefined],
          ['pending', '周二'],
        ])
        // what had been replaced before could not be named again
        expect(sent(provider.requests[3]!).said.at(-1)).toContain('"error":"not-pending"')
        expect(yield* press(cardsIn(view)[0]!.change, 'once')).toEqual({ status: 'replaced' })
        const after = yield* say('大会议室不要了')
        expect(cardsIn(after).map(({ status }) => status)).toEqual([
          'replaced',
          'replaced',
          'pending',
          'withdrawn',
        ])
        expect(sent(provider.requests[6]!).said.at(-1)).toContain('"error":"not-pending"')
        expect(yield* bookings).toHaveLength(1)
      }),
    )
  })

  it('lets no more wait than somebody decides on one by one', async () => {
    const days = Array.from({ length: 11 }, (_, index) => `第 ${index + 1} 天`)
    const provider = script(
      calls(...days.map((time) => call('book_room', { room: '三楼大会议室', time, note }))),
      writes('先处理这些。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const view = yield* say('订十一天', { ability: ROOMS })
        expect(cardsIn(view)).toHaveLength(10)
        expect(sent(provider.requests[1]!).said.at(-1)).toContain('"error":"too-many-pending"')
      }),
    )
  })
})
