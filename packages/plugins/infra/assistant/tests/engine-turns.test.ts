import { randomUUID } from 'node:crypto'
import { Deferred, Effect } from 'effect'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import {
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
  writes,
} from './support/engine.ts'
import { installWords } from './support/rooms.ts'

// How a turn goes, step by step, and how it ends
// (docs/architecture/assistant.md, 5).

beforeAll(installWords)

const search = (query = '') => call('search_rooms', { query })

describe.runIf(postgresAvailable)('a turn', () => {
  it.each([
    ['looks once more', { remaining: '再看看别的' }, ['text', 'text']],
    ['is over', {}, ['text']],
  ])('%s when something was decided while it wrote', async (_, left, wrote) => {
    let booking = ''
    const decided = Deferred.makeUnsafe<void>()
    const provider = scripted(
      { hold: (index) => (index === 1 ? Deferred.await(decided) : undefined) },
      () => calls(move(booking, '周五', 1, left)),
      writes('会改到周五。'),
      writes('没有别的了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read, press, settled, book } = yield* begin()
        booking = yield* book('二楼小会议室', '周四')
        yield* post('改到周五', { ability: ROOMS })
        yield* provider.whenReceived(2)
        const [card] = cardsIn(yield* read)
        expect(yield* press(card!.change, 'once')).toEqual({ status: 'done' })
        yield* Deferred.succeed(decided, undefined)
        const view = yield* settled
        expect(kindsIn(view)).toEqual(['user', 'change done', ...wrote])
        expect(provider.used).toBe(1 + wrote.length)
        // all in the one turn: nobody else began another for it
        const turns = yield* runSql(sql`select status from assistant_turns`)
        expect(turns.rows).toEqual([{ status: 'completed' }])
      }),
    )
  })

  it('puts right what was sent wrong, and shows nothing of it', async () => {
    const provider = script(
      calls(
        call('move_booking', { id: 'not-an-id', revision: '1', note, extra: true }),
        call('search_rooms', {}),
        call('nobody_knows_this', {}),
        call('find_person', { name: '小周' }),
      ),
      calls(search()),
      writes('有两间。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const done = yield* say('有哪些会议室？', { ability: ROOMS })
        expect(kindsIn(done)).toEqual(['user', 'step done', 'text'])
        const [bad, missing, unknown, closed] = sent(provider.requests[1]!).said.slice(-4)
        expect(bad).toContain('"error":"invalid-parameters"')
        expect(bad).toContain('"path":"id"')
        // it says what was wrong and never repeats what was sent
        expect(bad).not.toContain('not-an-id')
        expect(missing).toContain('"path":"query"')
        expect(unknown).toContain('"error":"unknown-tool"')
        expect(closed).toContain('"error":"ability-not-open"')
      }),
    )
  })

  const twice = call('search_rooms', { query: '' }, 'x')
  it.each([
    ['nothing at all', { content: '', usage: { prompt: 1, completion: 1 } }],
    ['the same call twice', calls(twice, twice)],
    ['more calls than anybody reads', calls(...Array.from({ length: 13 }, () => search()))],
    ['half an answer', { ...writes('有两'), incomplete: true }],
  ])('is cut off when the reply is %s', async (_, reply) => {
    const provider = script(reply, writes('有两间。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const cut = yield* say('有哪些会议室？', { ability: ROOMS })
        expect(cut.turn?.status).toBe('interrupted')
        expect(kindsIn(cut)).toEqual(['user'])
        // and can be gone on with
        expect((yield* say('继续')).turn?.status).toBe('completed')
      }),
    )
  })

  it.each([false, true])('sums up when it is out of steps, failing %s', async (failing) => {
    const provider = script(
      ...Array.from({ length: 16 }, (_, floor) => calls(search(`${floor} 楼`))),
      failing ? { status: 500 } : writes('先查到这里，回复“继续”接着查。'),
      writes('好的。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const view = yield* say('一直查', { ability: ROOMS })
        expect(view.turn).toMatchObject({ status: 'completed', limit: true })
        expect(kindsIn(view)).toHaveLength(18)
        expect(view.entries?.at(-1)).toMatchObject({
          kind: 'text',
          text: expect.stringContaining('继续'),
        })
        const summing = sent(provider.requests[16]!)
        expect(summing.tools).toEqual([])
        expect(summing.said.at(-1)).toContain('The step limit has been reached.')
        const after = yield* say('继续')
        expect(after.turn).toMatchObject({ status: 'completed', limit: false })
        expect(sent(provider.requests.at(-1)!).said.join('\n')).not.toContain('step limit')
      }),
    )
  })

  it.each([
    ['what became of a change that waits', () => call('change_status', { change: 3 })],
    ['a mistake it does not see', () => call('search_rooms', { query: 4 })],
    ['what it has read', () => search('二楼')],
  ])('sums up when it asks again and again: %s', async (_, asked) => {
    let booking = ''
    const provider = script(
      () => calls(move(booking, '周五')),
      ...Array.from({ length: 3 }, () => calls(asked())),
      writes('改期等你决定。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, book } = yield* begin()
        booking = yield* book('二楼小会议室', '周四')
        const view = yield* say('改到周五', { ability: ROOMS })
        // asked once it is an answer, twice it is a slip
        expect(provider.used).toBe(5)
        expect(view.turn).toMatchObject({ status: 'completed', limit: false })
        expect(kindsIn(view).at(-1)).toBe('text')
        const closing = sent(provider.requests[4]!)
        expect(closing.tools).toEqual([])
        expect(closing.said.at(-1)).toContain('were told the same')
      }),
    )
  })

  it('stops at once, with a line for what it was at', async () => {
    const provider = scripted(
      { hold: (index) => (index === 1 ? Effect.never : undefined) },
      calls(search()),
      writes('…'),
      writes('好的。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read, service, admin, id, say } = yield* begin()
        const { id: turn } = yield* post('有哪些会议室？', { ability: ROOMS })
        yield* provider.whenReceived(2)
        expect(yield* Effect.flip(post('再加一句'))).toMatchObject({ reason: 'busy' })
        expect(yield* Effect.flip(service.cancel(admin, id, randomUUID()))).toMatchObject({
          reason: 'conflict',
        })
        yield* service.cancel(admin, id, turn)
        expect((yield* read).turn).toMatchObject({ status: 'interrupted', current: null })
        // pressed again, it is stopped already
        yield* service.cancel(admin, id, turn)
        expect(kindsIn(yield* read)).toEqual(['user', 'step done'])
        expect((yield* say('继续')).turn?.status).toBe('completed')
      }),
    )
  })

  it('offers pages that can be opened, and only those', async () => {
    let booking = ''
    const offer = (page: string, id?: string) =>
      call('offer_page', { page, ...(id === undefined ? {} : { id }) })
    const provider = script(
      () =>
        calls(
          offer('rooms/list'),
          offer('rooms/booking'),
          offer('rooms/booking', '0199a0b0-0000-7000-8000-000000000000'),
          offer('rooms/floor'),
          offer('rooms/admin'),
        ),
      writes('在页面上看。'),
      () => calls(call('read_booking', { id: booking })),
      () => ({ ...calls(offer('rooms/booking', booking)), content: '可以在这里改。' }),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, book } = yield* begin()
        booking = yield* book('二楼小会议室', '周四')
        const here = yield* say('在哪里看？', {
          page: {
            id: 'rooms/floor',
            params: { floor: '2', side: 'east' },
            object: { type: 'booking', id: booking, name: '二楼小会议室' },
          },
        })
        // the one they are at fills in what no model could know
        expect(here.entries?.filter(({ kind }) => kind === 'page')).toMatchObject([
          { page: 'rooms/list', params: {} },
          { page: 'rooms/booking', params: { bookingId: booking }, object: { id: booking } },
          { page: 'rooms/floor', params: { floor: '2', side: 'east' }, object: null },
        ])
        const answers = sent(provider.requests[1]!).said.slice(-5)
        expect(answers[2]).toContain('"error":"cannot-open"')
        expect(answers[4]).toContain('"error":"unknown-page"')
        const after = yield* say('打开那个预订')
        // a button with a sentence to it is an answer: nobody is asked again
        expect(kindsIn(after).slice(-4)).toEqual(['user', 'step done', 'text', 'page'])
        expect(provider.used).toBe(4)
      }),
    )
  })

  it('offers a screen of something for the one they are in, or for the one that was named', async () => {
    const offer = (more: object = {}) => call('offer_page', { page: 'rooms/office', ...more })
    const provider = script(
      () =>
        calls(
          offer(),
          offer({ id: 'room-7' }),
          offer({ within: 'south' }),
          offer({ id: 'room-9' }),
          offer({ within: 'west' }),
        ),
      writes('在页面上看。'),
      () => calls(offer(), offer({ within: 'south', id: 'room-7' })),
      writes('好的。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const inside = yield* say('room-7 和 south 在哪里看？', {
          page: {
            id: 'rooms/floor',
            params: { floor: '2', side: 'east' },
            within: { type: 'office', id: 'north' },
          },
        })
        const office = (officeId: string, room?: string) => ({
          kind: 'page',
          page: 'rooms/office',
          params: { officeId },
          object: room ?? null,
        })
        const offered = (view: typeof inside) =>
          view.entries?.filter(({ kind }) => kind === 'page').map(({ id: _, ...page }) => page)
        // a room is named by its id alone, so its button only says which page
        expect(offered(inside)).toEqual([office('north'), office('north'), office('south')])
        const answers = sent(provider.requests[1]!).said.slice(-5)
        // one that never came up was made up, and is not opened in its place
        expect(answers[3]).toContain('"needs":["id (room)"]')
        expect(answers[4]).toContain('"needs":["within (office)"]')
        const outside = yield* say('再打开一次')
        expect(offered(outside)?.slice(3)).toEqual([office('south')])
        expect(sent(provider.requests[3]!).said.at(-2)).toContain('"needs":["within (office)"]')
      }),
    )
  })

  it('does not go on once the assistant was turned off', async () => {
    const off = Deferred.makeUnsafe<void>()
    const provider = scripted(
      { hold: (index) => (index === 0 ? Deferred.await(off) : undefined) },
      calls(search()),
      writes('好的。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read, change, say } = yield* begin()
        yield* post('有哪些会议室？', { ability: ROOMS })
        yield* provider.whenReceived(1)
        yield* change({ kind: 'disable' })
        yield* change({ kind: 'enable' })
        yield* Deferred.succeed(off, undefined)
        yield* Effect.sleep(50)
        const view = yield* read
        expect(view.turn?.status).toBe('interrupted')
        expect(kindsIn(view)).toEqual(['user'])
        expect(provider.used).toBe(1)
        expect((yield* say('继续')).turn?.status).toBe('completed')
      }),
    )
  })
})
