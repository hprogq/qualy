import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable } from '@qualy/plugin-database/testkit'
import { Assistant } from '../src/capability.ts'
import { compilePlaces, hereFor } from '../src/server/here.ts'
import { LOCALE, PEOPLE, ROOMS, begin, run, script, sent, writes } from './support/engine.ts'
import { NORTH, placesIn, waits } from './support/kinds.ts'
import { installWords, rooms } from './support/rooms.ts'

// Where somebody is, and what the assistant can do for them there
// (docs/architecture/assistant.md, 3.5).

beforeAll(installWords)

const labels = ({ asks }: Effect.Success<ReturnType<typeof hereFor>>) =>
  asks.map(({ label }) => label)

describe.runIf(postgresAvailable)('the page somebody has open', () => {
  it('is called what its owner calls it, for whoever may see it', async () => {
    await run(
      script(),
      Effect.gen(function* () {
        const { admin, colleague, book } = yield* begin()
        const bookingId = yield* book('二楼小会议室', '周四')
        const at = { page: 'rooms/booking', params: { bookingId } }
        expect(yield* hereFor(admin, LOCALE, at)).toMatchObject({
          about: { icon: 'calendar-clock', name: '二楼小会议室' },
          offers: '查看和调整二楼小会议室的预订',
        })
        // to anybody else, and for one that does not exist, it is a page like any other
        for (const [as, id] of [
          [colleague, bookingId],
          [admin, NORTH],
          [admin, 'no id at all'],
        ] as const) {
          const { about } = yield* hereFor(as, LOCALE, { ...at, params: { bookingId: id } })
          expect(about).toEqual({ icon: 'file-text', name: 'Booking' })
        }
      }),
    )
  })

  it('has what its abilities offer there, and first of all what waits there', async () => {
    await run(
      script(),
      Effect.gen(function* () {
        const { admin, book, change } = yield* begin()
        const at = {
          page: 'rooms/booking',
          params: { bookingId: yield* book('二楼小会议室', '周四') },
        }
        const before = yield* hereFor(admin, LOCALE, at)
        expect(labels(before)).toEqual([
          '读取预订',
          '调整预订时间',
          '怎样预订会议室？',
          '介绍本页功能',
        ])
        // what is to be said first is asked for, and not sent as it is
        expect(before.asks.map(({ write }) => write).slice(0, 2)).toEqual([
          null,
          { fill: '', wants: '时间' },
        ])
        waits.late = true
        const late = yield* hereFor(admin, LOCALE, at)
        expect(labels(late)).toEqual([
          '处理已过期的预订',
          '读取预订',
          '调整预订时间',
          '怎样预订会议室？',
        ])
        expect(late.asks.map(({ due }) => due)).toEqual([true, false, false, false])
        // a page no ability has anything for is explained itself, as far as they may use it
        const list = yield* hereFor(admin, LOCALE, { page: 'rooms/list' })
        expect(list).toMatchObject({
          about: { name: 'My bookings' },
          offers: '了解“My bookings”的功能和操作',
          asks: [
            { ability: null, label: '怎样预订会议室？', write: null },
            {
              ability: null,
              label: '介绍本页功能',
              says: '请介绍“My bookings”页面有哪些功能，分别怎样使用。',
            },
          ],
        })
        // one that is not theirs has nothing, and nothing is made up for it
        for (const page of ['rooms/admin', 'nowhere/at-all', undefined])
          expect(yield* hereFor(admin, LOCALE, { page })).toEqual({
            about: null,
            offers: '查会议室、预订和改期和look a colleague up',
            asks: [],
          })
        // what is closed is offered nowhere, and how the page is used is still told
        yield* change({ kind: 'close', capabilities: [ROOMS] })
        expect(labels(yield* hereFor(admin, LOCALE, at))).toEqual([
          '怎样预订会议室？',
          '介绍本页功能',
        ])
        expect(PEOPLE).toBe('people.directory')
      }),
    )
  })

  it('says of a person only that it is one, to anybody but the reader', async () => {
    const provider = script(writes('好的。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, admin } = yield* begin()
        const page = { id: 'people/card', params: { personId: NORTH } }
        expect(
          (yield* hereFor(admin, LOCALE, { page: page.id, params: page.params })).about,
        ).toEqual({ icon: 'user-round', name: '周同事' })
        const view = yield* say('这是谁？', { page })
        expect(view.entries?.[0]).toMatchObject({ on: [{ icon: 'user-round', name: '周同事' }] })
        const { said } = sent(provider.requests[0]!)
        expect(said.at(-1)).toContain('"page":{"id":"people/card","object":{"type":"person"}}')
        expect(JSON.stringify(provider.requests[0]!.body)).not.toContain('周同事')
        expect(JSON.stringify(provider.requests[0]!.body)).not.toContain(NORTH)
      }),
    )
  })

  it('says no more of a person whose thing it is about', async () => {
    const provider = script(writes('好的。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, book } = yield* begin()
        const bookingId = yield* book('二楼小会议室', '周四')
        yield* say('改到周五', {
          page: { id: 'people/booking', params: { personId: NORTH, bookingId } },
        })
        const { said } = sent(provider.requests[0]!)
        expect(said.at(-1)).toContain('"within":{"type":"person"}')
        expect(said.at(-1)).toContain('二楼小会议室')
        expect(JSON.stringify(provider.requests[0]!.body)).not.toContain('周同事')
        expect(JSON.stringify(provider.requests[0]!.body)).not.toContain(NORTH)
      }),
    )
  })

  it('is offered something by one ability once', async () => {
    const twice = placesIn(Assistant.here(rooms, { booking: { asks: [] } }))
    const build = Effect.exit(compilePlaces([twice, twice]))
    expect(await Effect.runPromise(build)).toMatchObject({ _tag: 'Failure' })
  })
})
