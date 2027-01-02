import { randomUUID } from 'node:crypto'
import { Deferred, Effect } from 'effect'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { RecordedRequest } from '@qualy/plugin-llm/testkit'
import type { Entry, View } from '../src/view.ts'
import {
  PEOPLE,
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
import { BOOKING_HELP } from './support/help.ts'
import { NORTH, SOUTH } from './support/kinds.ts'
import { installWords } from './support/rooms.ts'

// How a turn goes, step by step, and how it ends
// (docs/architecture/assistant.md, 5).

beforeAll(installWords)

const search = (query = '') => call('search_rooms', { query })

/** where the replies of a conversation lead */
const linked = (view: { readonly entries?: readonly Entry[] | null }) =>
  view.entries?.flatMap((entry) => (entry.kind === 'text' ? entry.links : [])) ?? []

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
  const usage = { prompt: 300, completion: 60 }
  /** how the last turn is on record, which is more than its reader is told */
  const recorded = runSql(
    sql`select status, error_code as why from assistant_turns order by created_at desc, id desc limit 1`,
  ).pipe(Effect.map(({ rows }) => rows[0]))
  /** a turn is asked to close with nothing left to call, and with a note only its model sees */
  const closedBy = (request: RecordedRequest) => {
    const { tools, said } = sent(request)
    expect(tools).toEqual([])
    expect(said.at(-1)).toMatch(/^user A note from Qualy, not written by the person\./)
    return said.at(-1)
  }

  it.each([
    ['nothing at all', { content: '', usage }],
    ['nothing anybody could read', { content: ' \n', usage }],
    ['the same call twice', calls(twice, twice)],
    ['more calls than anybody reads', calls(...Array.from({ length: 13 }, () => search()))],
    ['half an answer', { ...writes('有两'), incomplete: true as const }],
    ['longer than an answer may be', { ...writes('有两'), incomplete: 'length' as const }],
  ])('has its model close it when a reply is %s', async (_, reply) => {
    const provider = script(reply, writes('还没有查到，换个日期可以再试。'), writes('有两间。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const view = yield* say('有哪些会议室？', { ability: ROOMS })
        // the reader has an answer, and nothing beside it
        expect(view.turn).toMatchObject({ status: 'completed', broken: null })
        expect(view.entries?.slice(1)).toEqual([
          expect.objectContaining({ kind: 'text', text: '还没有查到，换个日期可以再试。' }),
        ])
        expect(closedBy(provider.requests[1]!)).toContain('could not be used')
        expect(yield* recorded).toEqual({ status: 'completed', why: 'unusable' })
        expect((yield* say('明天呢？')).turn?.status).toBe('completed')
        expect(sent(provider.requests[2]!).said.join('\n')).not.toContain('A note from Qualy')
      }),
    )
  })

  it.each([
    ['as often as one turn may', { steps: 3 }, 3, 'steps'],
    // the first request fits, and with it on the bill the second does not
    ['as much as one turn may spend', { budget: 50 }, 1, 'budget'],
  ])('has its model close it once it asked %s', async (_, turn, steps, why) => {
    const provider = script(
      ...Array.from({ length: steps }, (_, floor) => ({
        ...calls(search(`${floor} 楼`)),
        usage: { prompt: 20_000, completion: 60 },
      })),
      writes('已查到二楼。三楼还没有查，需要的话我接着查。'),
      writes('三楼没有。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const view = yield* say('一层一层查', { ability: ROOMS })
        expect(view.turn).toMatchObject({ status: 'completed', broken: null })
        expect(kindsIn(view)).toEqual([
          'user',
          ...Array.from({ length: steps }, () => 'step done'),
          'text',
        ])
        expect(closedBy(provider.requests[steps]!)).toContain('as long as one message allows')
        expect(yield* recorded).toEqual({ status: 'completed', why })
        // every turn has what one turn may have
        expect((yield* say('接着查')).turn).toMatchObject({ status: 'completed', broken: null })
        expect(yield* recorded).toEqual({ status: 'completed', why: null })
      }),
      { turn },
    )
  })

  // 112 KB each: with the third of them it is time to make notes
  const pasted = (word: string) => word.repeat(37_500)

  it('goes on in the same conversation however much was said, by notes of the earlier part', async () => {
    const provider = script(
      writes('好的。'),
      writes('好的。'),
      writes('要点：周会在二楼，可坐 10 人。'),
      writes('看完了。'),
      calls(search()),
      writes('二楼有一间。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        yield* say(pasted('甲'), { ability: ROOMS })
        yield* say(pasted('乙'))
        const view = yield* say(pasted('丙'))
        expect(view.turn).toMatchObject({ status: 'completed', broken: null })
        // the notes are asked for with all of it, and then sent in its place
        const [, , asked, next] = provider.requests.map((one) => sent(one).said.join('\n'))
        expect(asked).toContain('甲甲')
        expect(asked).toContain('go on from the notes you write now')
        // of the words it began with as much as says what it is for
        expect(next!.split('甲').length).toBeLessThan(1_100)
        expect(next).not.toContain('乙乙')
        expect(next).toContain('丙丙')
        expect(next).toContain('可坐 10 人')
        // what its reader has of it is all of it, with a line where the notes begin
        expect(kindsIn(view)).toEqual(['user', 'text', 'user', 'text', 'user', 'digested', 'text'])
        // and no more of them are made until there is need again
        expect((yield* say('二楼呢？')).turn).toMatchObject({ status: 'completed', broken: null })
        expect(provider.requests).toHaveLength(6)
        expect(sent(provider.requests[5]!).said.join('\n')).toContain('可坐 10 人')
      }),
    )
  })

  it('goes on without notes where its model writes none, as long as that is possible', async () => {
    const none = { ...writes(''), usage: { prompt: 10, completion: 0 } }
    const provider = script(
      writes('好的。'),
      writes('好的。'),
      none,
      writes('看完了。'),
      none,
      writes('也看完了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        for (const word of ['甲', '乙', '丙']) yield* say(pasted(word), { ability: ROOMS })
        // a little over it all of it is still sent
        expect(sent(provider.requests[3]!).said.join('\n')).toContain('甲甲')
        const view = yield* say(pasted('丁'))
        expect(view.turn).toMatchObject({ status: 'completed', broken: null })
        const last = sent(provider.requests[5]!).said.join('\n')
        expect(last).not.toContain('乙乙')
        expect(last).toContain('丁丁')
        // what it began with is the platform's to tell
        expect(last).toContain('甲甲')
        expect(last.split('甲').length).toBeLessThan(1_100)
      }),
    )
  })

  it.each([
    ['what became of a change that waits', () => call('change_status', { change: 3 })],
    ['a mistake it does not see', () => call('search_rooms', { query: 4 })],
    ['what it has read', () => search('二楼')],
  ])('has its model close it when it asks again and again: %s', async (_, asked) => {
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
        expect(view.turn).toMatchObject({ status: 'completed', broken: null })
        expect(kindsIn(view).at(-1)).toBe('text')
        expect(closedBy(provider.requests[4]!)).toContain('were told the same')
        expect(yield* recorded).toEqual({ status: 'completed', why: 'circles' })
      }),
    )
  })

  it.each([
    ['is out of steps', { steps: 2 }, () => search(randomUUID()), '发送新消息可以继续'],
    ['goes round in circles', {}, () => search('二楼'), '没有得到新的结果'],
  ])(
    'has a sentence ready when it %s and does not close it either',
    async (_, turn, asked, said) => {
      for (const reply of [{ status: 500 }, { content: ' ', usage }]) {
        const all = 'steps' in turn ? 2 : 3
        const provider = script(...Array.from({ length: all }, () => calls(asked())), reply)
        await run(
          provider,
          Effect.gen(function* () {
            const { say } = yield* begin()
            const view = yield* say('查一下', { ability: ROOMS })
            expect(provider.used).toBe(all + 1)
            expect(view.turn).toMatchObject({ status: 'completed', broken: null })
            expect(view.entries?.at(-1)).toMatchObject({
              kind: 'text',
              text: expect.stringContaining(said),
            })
          }),
          { turn },
        )
      }
    },
  )

  it.each([
    [{ status: 500 }, 'failed', 'provider-error'],
    [{ status: 429 }, 'failed', 'rate-limited'],
    [{ transportFailure: true as const }, 'failed', 'unreachable'],
    // nobody answers until whoever runs it has seen to the key
    [{ status: 401 }, 'unavailable', 'rejected'],
  ])('says that it was broken off when no model answers: %o', async (reply, broken, why) => {
    const provider = script(reply, writes('有两间。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const view = yield* say('有哪些会议室？', { ability: ROOMS })
        expect(view.turn).toMatchObject({ status: 'interrupted', broken })
        expect(kindsIn(view)).toEqual(['user'])
        expect(yield* recorded).toEqual({ status: 'interrupted', why })
        // and can be gone on with
        expect((yield* say('再试一次')).turn).toMatchObject({ status: 'completed', broken: null })
      }),
    )
  })

  it('is read along while it is written, and stands once when it is whole', async () => {
    const rest = Deferred.makeUnsafe<void>()
    const provider = script(calls(search()), {
      ...writes('有两间空着，'),
      later: { content: '都可以坐十个人。', after: Deferred.await(rest) },
    })
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read } = yield* begin()
        yield* post('有哪些会议室？', { ability: ROOMS })
        const until = (right: (view: View) => boolean): Effect.Effect<View, any, any> =>
          Effect.flatMap(read, (view) =>
            right(view)
              ? Effect.succeed(view)
              : Effect.andThen(
                  Effect.sleep('10 millis'),
                  Effect.suspend(() => until(right)),
                ),
          )
        const half = yield* until(({ turn }) => turn?.writing != null)
        expect(half.turn).toMatchObject({ status: 'running', writing: '有两间空着，' })
        // it is no part of the conversation yet
        expect(kindsIn(half)).toEqual(['user', 'step done'])
        yield* Deferred.succeed(rest, undefined)
        const whole = yield* until(({ turn }) => turn?.status === 'completed')
        expect(whole.turn?.writing).toBeNull()
        expect(whole.entries!.at(-1)).toMatchObject({ text: '有两间空着，都可以坐十个人。' })
      }),
    )
  })

  it('keeps what its reader has seen of a reply when it is stopped, and a model reads it', async () => {
    const provider = script(
      { ...writes('有两间'), later: { content: '……', after: Effect.never } },
      writes('好的。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read, service, admin, id, say } = yield* begin()
        const { id: turn } = yield* post('有哪些会议室？')
        while ((yield* read).turn?.writing == null) yield* Effect.sleep('10 millis')
        yield* service.cancel(admin, id, turn)
        const after = yield* read
        expect(after.turn).toMatchObject({ status: 'interrupted', writing: null })
        expect(kindsIn(after)).toEqual(['user', 'text'])
        expect(after.entries!.at(-1)).toMatchObject({ text: '有两间' })
        expect((yield* say('继续')).turn?.status).toBe('completed')
        expect(JSON.stringify(provider.requests.at(-1)!.body['messages'])).toContain('有两间')
      }),
    )
  })

  it('keeps it as well when the model breaks off in the middle of it', async () => {
    const provider = script({
      ...writes('有两间空着，'),
      later: { after: Effect.die(new Error('gone')) },
    })
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const view = yield* say('有哪些会议室？')
        expect(view.turn).toMatchObject({ status: 'interrupted', broken: 'failed' })
        expect(kindsIn(view)).toEqual(['user', 'text'])
        expect(view.entries!.at(-1)).toMatchObject({ text: '有两间空着，' })
      }),
    )
  })

  it('keeps nothing that was written with an ability which is closed by then', async () => {
    const provider = script(calls(search()), {
      ...writes('有两间'),
      later: { after: Effect.never },
    })
    await run(
      provider,
      Effect.gen(function* () {
        const { post, read, service, admin, id, change } = yield* begin()
        const { id: turn } = yield* post('有哪些会议室？', { ability: ROOMS })
        while ((yield* read).turn?.writing == null) yield* Effect.sleep('10 millis')
        yield* change({ kind: 'close', capabilities: [ROOMS] })
        yield* service.cancel(admin, id, turn)
        expect(kindsIn(yield* read)).not.toContain('text')
      }),
    )
  })

  it('says what it is about to do while the call is still being written', async () => {
    const rest = Deferred.makeUnsafe<void>()
    const wanted = [
      { room: '一楼会议室', time: '周三上午' },
      { room: '二楼小会议室', time: '周四下午' },
    ]
    // the second one is there but for its time, and nothing that comes after it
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
        const { post, read, settled } = yield* begin()
        yield* post('订两间', { ability: ROOMS })
        while (!(yield* read).turn?.current?.names.length) yield* Effect.sleep('10 millis')
        const half = yield* read
        expect(half.turn).toMatchObject({
          status: 'running',
          writing: null,
          current: { label: '正在准备预订', names: ['一楼会议室'], text: null, written: false },
        })
        // it is no part of the conversation, and there is nothing to decide on yet
        expect(kindsIn(half)).toEqual(['user'])
        // the provider would keep the call back until it is whole if it were not asked
        expect(provider.requests[0]!.body).toMatchObject({ stream: true, tool_stream: true })
        yield* Deferred.succeed(rest, undefined)
        const whole = yield* settled
        expect(kindsIn(whole)).toEqual(['user', 'change pending', 'text'])
        expect(whole.turn?.current).toBeNull()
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
        expect((yield* read).turn).toMatchObject({
          status: 'interrupted',
          broken: 'stopped',
          current: null,
        })
        // pressed again, it is stopped already
        yield* service.cancel(admin, id, turn)
        expect(kindsIn(yield* read)).toEqual(['user', 'step done'])
        expect((yield* say('继续')).turn?.status).toBe('completed')
      }),
    )
  })

  it('leads to pages that can be opened, and only to those', async () => {
    let booking = ''
    const to = (page: string, more = '') => `[看](page:${page}${more})`
    const provider = script(
      () =>
        writes(
          [
            to('rooms/list'),
            // never named in the conversation, so it was made up
            to('rooms/booking', '?id=0199a0b0-0000-7000-8000-000000000000'),
            to('rooms/booking'),
            to('rooms/floor'),
            to('rooms/admin'),
            to('rooms/nowhere'),
          ].join(' '),
        ),
      () => calls(call('read_booking', { id: booking })),
      () => writes(`可以在${to('rooms/booking', `?id=${booking}`)}改。`),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, book } = yield* begin()
        booking = yield* book('二楼小会议室', '周四')
        const here = yield* say('在哪里看？', {
          page: { id: 'rooms/list', params: {} },
        })
        // the one that is open is a link like any other
        expect(linked(here)).toMatchObject([{ page: 'rooms/list', params: {}, object: null }])
        const there = yield* say('打开那个预订', { ability: ROOMS })
        expect(linked(there).slice(1)).toMatchObject([
          {
            address: `page:rooms/booking?id=${booking}`,
            page: 'rooms/booking',
            params: { bookingId: booking },
            object: { type: 'booking', id: booking },
          },
        ])
      }),
    )
  })

  it('fills in what no model could know from where they are', async () => {
    let booking = ''
    const provider = script(
      writes('[列表](page:rooms/list)、[预订](page:rooms/booking)、[平面图](page:rooms/floor)'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, book } = yield* begin()
        booking = yield* book('二楼小会议室', '周四')
        const view = yield* say('在哪里看？', {
          page: { id: 'rooms/floor', params: { floor: '2', side: 'east', booking } },
        })
        expect(linked(view)).toMatchObject([
          { page: 'rooms/list', params: {}, object: null },
          { page: 'rooms/floor', params: { floor: '2', side: 'east' }, object: null },
          { page: 'rooms/booking', params: { bookingId: booking }, object: { id: booking } },
        ])
      }),
    )
  })

  it('leads to a screen of the thing they are in, or of the one that was named', async () => {
    const to = (more = '') => `[看](page:rooms/office${more})`
    const all = ['', '?id=room-7', `?within=${SOUTH}`, '?id=room-9', '?within=west'].map(to)
    const provider = script(writes(all.join(' ')), writes(all.join(' ')))
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const office = (officeId: string, room?: string) => ({
          page: 'rooms/office',
          params: { officeId },
          object: room === undefined ? null : { type: 'room', id: room },
        })
        const offered = (view: Effect.Success<ReturnType<typeof say>>) =>
          linked(view).map(({ address: _, ...link }) => link)
        const inside = yield* say(`room-7 和 ${SOUTH} 在哪里看？`, {
          page: { id: 'rooms/office', params: { officeId: NORTH } },
        })
        // one that never came up was made up, and the office is opened without
        // it
        expect(offered(inside)).toEqual([
          office(NORTH),
          office(NORTH, 'room-7'),
          office(NORTH),
          office(SOUTH),
        ])
        const outside = yield* say('再打开一次')
        expect(offered(outside).slice(4)).toEqual([office(SOUTH)])
      }),
    )
  })

  it('tells a model when a message was written, on the clock of whoever wrote it', async () => {
    const provider = script(writes('好的。'), writes('好的。'), writes('好的。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const view = yield* say('今天有哪些会？', { zone: 'Asia/Tokyo' })
        expect(sent(provider.requests[0]!).said.at(-1)).toMatch(
          /"sent":"[A-Z][a-z]+day \d{4}-\d\d-\d\d \d\d:\d\d, Asia\/Tokyo"/u,
        )
        // it stands beside what was said and is no part of it
        expect(view.entries?.[0]).toMatchObject({ kind: 'user', text: '今天有哪些会？' })
        yield* say('明天呢？', { zone: 'Nowhere/At all' })
        expect(sent(provider.requests[1]!).said.at(-1)).toBe('user 明天呢？')
      }),
    )
  })

  it('numbers what there is to see of a read, for a reply to put it where it belongs', async () => {
    const find = (name: string) => calls(call('find_person', { name }))
    const provider = script(
      () => find('Ada'),
      () => find('Ben'),
      writes('找到了：\n\n[同事](card:2)'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin({ allowed: [ROOMS, PEOPLE] })
        const view = yield* say('找一下 Ada 和 Ben', { ability: PEOPLE })
        const steps = view.entries!.filter(({ kind }) => kind === 'step')
        expect(steps).toMatchObject([
          {
            shows: {
              number: 1,
              title: '同事',
              blocks: [{ items: [{ name: 'Ada of the archive' }] }],
            },
          },
          { shows: { number: 2, page: { id: 'rooms/list' } } },
        ])
        // the model is told what to call it by
        expect(sent(provider.requests[2]!).said.at(-1)).toContain('"card":"card:2"')
      }),
    )
  })

  it('reads how something is done, as far as the one who asks can do it', async () => {
    const provider = script(
      () => calls(call('read_help', { topics: [BOOKING_HELP, 'rooms/how-to-close'] })),
      () => calls(call('read_help', { topics: ['rooms/administration', 'rooms/admin'] })),
      () => calls(call('read_help', { topics: ['rooms/list'] })),
      writes('在[我的预订](page:rooms/list)页新建。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say } = yield* begin()
        const view = yield* say('怎样预订？')
        // it is looked up, not done: no line says so
        expect(kindsIn(view)).toEqual(['user', 'text'])
        expect(linked(view)).toMatchObject([{ page: 'rooms/list' }])
        const [first, second, third, fourth] = provider.requests
        expect(JSON.stringify(first)).toContain(`- ${BOOKING_HELP} | 预订会议室`)
        // what they may not do is known by its name, and by nothing else of it
        expect(JSON.stringify(first)).toContain('- 关闭会议室')
        expect(JSON.stringify(first)).not.toContain('rooms/how-to-close')
        const read = sent(second!).said.at(-1)!
        expect(read).toContain('press “新建预订”.')
        expect(read).not.toContain('Nobody here may')
        // a part that takes more than they have is left out, and one of several is enough
        expect(read).not.toContain('关闭')
        expect(read).toContain('Ask here for a free one.')
        expect(sent(third!).said.at(-1)).toContain('"error":"unknown-topic"')
        // a whole page is its topics, and what others have put on it for this reader
        const page = sent(fourth!).said.at(-1)!
        expect(page).toContain('press “新建预订”.')
        expect(page).toContain('- “同事” shows who is in.')
        expect(page).not.toContain('Nobody here')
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
