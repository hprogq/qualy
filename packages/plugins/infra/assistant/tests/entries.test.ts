import { beforeAll, describe, expect, it } from 'vitest'
import { Prompt } from 'effect/ai'
import { compileAbilities, type AbilityTools } from '../src/capability.ts'
import { changesIn } from '../src/server/changes.ts'
import { project } from '../src/server/entries.ts'
import { opening, outcome, resultPart, silent, toolMessage } from '../src/server/log.ts'
import { blank, type Work } from '../src/server/work.ts'
import type { ChangeEntry } from '../src/view.ts'
import { abilityIn } from '../src/testkit.ts'
import { answers, asks, calls, kept, written, writes, type Row } from './support/rows.ts'
import { kinds } from './support/kinds.ts'
import { installWords, roomTools } from './support/rooms.ts'

beforeAll(installWords)

const rooms = abilityIn(roomTools)
const catalog = compileAbilities([rooms])
const today = { usable: true, allowed: true, conditions: 'today' }
const show = (rows: readonly Row[], over: Partial<Parameters<typeof project>[0]> = {}) =>
  project({
    rows: written(...rows),
    work: blank,
    catalog,
    kinds,
    standing: new Map([['rooms.booking', today]]),
    asked: null,
    locale: 'zh-CN',
    ...over,
  })

const id = '00000000-0000-4000-8000-000000000001'
const BOOKING = { id, room: '二楼小会议室', time: '周四', revision: 1, guests: [] }
const move = { id, revision: 1, time: '周五', note: '改到周五' }
const booking = { type: 'booking', id, name: '二楼小会议室', version: '1' }
const submitted = (over: Parameters<typeof kept>[0] = {}, status = 'pending'): readonly Row[] => [
  { says: calls('move_booking', move) },
  {
    says: answers('move_booking', { status: 'pending', change: 2 }),
    status,
    artifact: kept({ object: booking, ...over }),
  },
]
const card = (
  over: Parameters<typeof kept>[0] = {},
  status = 'pending',
  more: Partial<Parameters<typeof project>[0]> = {},
) => {
  const entry = show(submitted(over, status), more).entries[0] as ChangeEntry
  // about one thing: with what it says of that thing
  return { ...entry.lines[0], ...entry }
}

describe('what a reply rests on', () => {
  const read = (over: Partial<typeof BOOKING> = {}, came = 'done'): readonly Row[] => [
    { says: calls('read_booking', { id }) },
    { says: answers('read_booking', { ...BOOKING, ...over }), artifact: { came } },
  ]
  const citesOf = (rows: readonly Row[], more: Partial<Parameters<typeof project>[0]> = {}) =>
    show(rows, more).entries.flatMap((entry) => (entry.kind === 'text' ? [entry.cites] : []))

  it('can be looked at wherever it is named, letter for letter', () => {
    const [before, after, wrong] = citesOf([
      { says: writes('二楼小会议室的预订还没有看过。') },
      ...read(),
      { says: writes('按照**二楼小会议室的预订**，改到周五可以。') },
      { says: writes('三楼小会议室的预订也是周四。') },
    ])
    // what is found later was not what this rested on
    expect(before).toEqual([])
    expect(after).toEqual([
      {
        name: '二楼小会议室的预订',
        text: '周四，**0** 人参加',
        object: expect.objectContaining({ type: 'booking', id, name: '二楼小会议室' }),
      },
    ])
    // a name nothing was found under is only words
    expect(wrong).toEqual([])
  })

  it('is the longer one of two names that begin alike, and what was found last', () => {
    const [cites] = citesOf([
      ...read({ room: '二楼', time: '周一' }),
      ...read({ room: '二楼', time: '周二' }),
      ...read({ room: '二楼的预订和会议室' }),
      { says: writes('见二楼的预订和会议室的预订；另见二楼的预订。') },
    ])
    expect(cites!.map(({ name, text }) => [name, text.slice(0, 2)])).toEqual([
      ['二楼的预订和会议室的预订', '周四'],
      ['二楼的预订', '周二'],
    ])
  })

  it('is not shown of an ability that may not be used any more, nor of a read that failed', () => {
    const reply: Row = { says: writes('按照二楼小会议室的预订，可以。') }
    const closed = new Map([['rooms.booking', { ...today, usable: false }]])
    expect(citesOf([...read(), reply], { standing: closed })).toEqual([[]])
    expect(citesOf([...read({}, 'refused'), reply])).toEqual([[]])
  })
})

describe('what a reader gets of a conversation', () => {
  const talk: readonly Row[] = [
    {
      says: asks('我的预订改到周五，行吗？'),
      artifact: { text: '我的预订改到周五，行吗？', attachments: ['议程.txt'] },
    },
    { says: opening(1, 'rooms.booking').prompt, artifact: { opened: 'rooms.booking' } },
    { says: calls('read_booking', { id }) },
    { says: answers('read_booking', BOOKING), artifact: { came: 'done' } },
    ...submitted(),
    { says: writes('请在卡片上确认。') },
  ]

  it('is what happened, in the words of its abilities, and none of the machinery', () => {
    const { entries } = show(talk)
    expect(entries).toMatchObject([
      { kind: 'user', text: '我的预订改到周五，行吗？', files: [{ name: '议程.txt', icon: null }] },
      {
        kind: 'step',
        state: 'done',
        label: '读取预订',
        outcome: null,
        object: { type: 'booking', label: '预订', icon: 'calendar-clock', id, name: BOOKING.room },
      },
      { kind: 'change', change: 6, status: 'pending', operation: '调整预订时间' },
      { kind: 'text', text: '请在卡片上确认。' },
    ])
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length)
    const said = JSON.stringify(entries)
    for (const inner of ['read_booking', 'move_booking', 'rooms.booking', 'revision', 'guide'])
      expect(said).not.toContain(inner)
  })

  it('follows the language of the page that asks', () => {
    expect(show(talk, { locale: 'en-US' }).entries.slice(1, 3)).toMatchObject([
      { label: 'Read a booking', object: { label: 'Booking' } },
      { operation: 'Move a booking', undo: 'You can move it back' },
    ])
  })

  it('says how each call came out, and nothing of one the model had to put right', () => {
    const came = (kind: string, value: unknown, tool = 'move_booking', params: object = move) =>
      show([
        { says: calls('read_booking', { id }) },
        { says: answers('read_booking', BOOKING), artifact: { came: 'done' } },
        { says: calls(tool, params) },
        { says: answers(tool, value, tool, kind !== 'unchanged'), artifact: { came: kind } },
      ]).entries[1]
    // the plugin has words for its own refusals
    const searched = (error: string) => came('refused', { error }, 'search_rooms', { query: '' })
    expect(searched('paused')).toMatchObject({
      state: 'failed',
      label: '查找会议室',
      outcome: '会议室查询已暂停',
    })
    // that something did not work says nothing to anybody without words for it
    expect(searched('not-found')).toBeUndefined()
    // and what was submitted and sent back is put right before anybody sees it
    expect(came('refused', { error: 'taken' })).toBeUndefined()
    expect(came('unchanged', { status: 'unchanged' })).toMatchObject({
      state: 'done',
      outcome: '无需修改',
    })
    expect(came('too-large', { error: 'too-large' })).toMatchObject({
      state: 'failed',
      outcome: '内容过长，未能读取',
    })
    expect(came('unavailable', { error: 'unavailable' })).toMatchObject({
      state: 'refused',
      outcome: '未能使用',
    })
    expect(came('corrected', { error: 'invalid-parameters' })).toBeUndefined()
    // they said no themselves, which has a line of its own
    expect(came('unavailable', { error: 'user-declined' })).toBeUndefined()
  })

  it('has a line for what no declaration has words for any more', () => {
    const generic = { kind: 'step', state: 'done', label: '完成一项操作', object: null }
    const old = (name: string, params: unknown, given = catalog) =>
      show([{ says: calls(name, params) }, { says: answers(name, { x: '机密' }) }], {
        catalog: given,
      }).entries
    expect(old('gone_tool', { x: '机密' })).toMatchObject([generic])
    expect(old('read_booking', { id: '机密' })).toMatchObject([generic])
    // one that breaks on what is stored loses its own line, not the conversation
    const breaking: AbilityTools = {
      ...rooms,
      tools: Object.fromEntries(
        Object.entries(rooms.tools).map(([key, tool]) => [
          key,
          {
            ...tool,
            say: () => {
              throw new Error('no words')
            },
          },
        ]),
      ),
    }
    expect(old('read_booking', { id }, compileAbilities([breaking]))).toMatchObject([generic])
  })

  it('pairs an answer with its question, and leaves out what was not answered', () => {
    const asked = Prompt.fromMessages([
      Prompt.makeMessage('assistant', {
        content: ['哪一间？', '几个人？', '要投影吗？'].map((question, at) =>
          Prompt.makePart('tool-call', {
            id: `q${at}`,
            name: 'ask_user',
            params: { question },
            providerExecuted: false,
          }),
        ),
      }),
    ])
    const reply = (at: number, value: unknown) =>
      resultPart({ id: `q${at}`, name: 'ask_user' }, value)
    const { entries } = show([
      { says: asked },
      {
        says: toolMessage(
          reply(0, { choice: '二楼小会议室', note: '靠窗' }),
          reply(1, { choice: null, note: '12 人' }),
          reply(2, { skipped: true }),
        ),
      },
    ])
    expect(entries).toMatchObject([
      {
        kind: 'answers',
        pairs: [
          { question: '哪一间？', answer: '二楼小会议室\n靠窗' },
          { question: '几个人？', answer: '12 人' },
        ],
      },
    ])
  })

  it('keeps what was said about an ability where it was said', () => {
    const gate = (decision?: string) => ({
      says: calls('read_booking', { id }),
      artifact: {
        gate: true,
        requiresCapability: 'rooms.booking',
        conditions: 'today',
        name: 'Room booking',
        ...(decision ? { decision } : {}),
      },
    })
    const { entries } = show([gate('decline'), gate('skipped'), gate(), gate()], { asked: 'm-4' })
    expect(entries).toMatchObject([
      { kind: 'permission', name: '会议室预订', decision: 'decline' },
      { kind: 'permission', decision: 'skipped' },
      // nobody answered, and nobody is asked any more
      { kind: 'permission', decision: 'unavailable' },
      { kind: 'permission', decision: null },
    ])
  })

  it('shows the step under way and the one that was stopped in the same words', () => {
    const step = rooms.tools['read']!.say({ id })
    const known = {
      says: asks('这个预订'),
      artifact: {
        text: '这个预订',
        page: { id: 'rooms/booking', params: { id }, object: booking },
      },
    }
    const { entries, running } = show(
      [known, { says: silent, artifact: { stopped: { type: 'booking', step } } }],
      { running: { type: 'booking', step, names: [], text: null, written: true } },
    )
    expect(running).toMatchObject({ label: '正在读取预订', object: { name: BOOKING.room } })
    expect(entries[1]).toMatchObject({
      kind: 'step',
      state: 'stopped',
      label: '读取预订',
      outcome: '已停止',
      object: { name: BOOKING.room },
    })
  })

  it('knows what a thing is kept in from where it came up', () => {
    const office = { type: 'office', id: 'north' }
    const step = rooms.tools['read']!.say({ id })
    const lines = show([
      {
        says: asks('这个预订'),
        artifact: {
          text: '这个预订',
          page: { id: 'rooms/booking', params: { id }, object: booking, within: office },
        },
      },
      { says: calls('read_booking', { id }) },
      { says: answers('read_booking', BOOKING), artifact: { came: 'done' } },
      { says: silent, artifact: { stopped: { type: 'booking', step } } },
    ]).entries
    expect(lines.slice(1)).toMatchObject([
      { kind: 'step', object: { name: BOOKING.room, within: office } },
      { kind: 'step', object: { name: BOOKING.room, within: office } },
    ])
  })

  it('says where the addresses in a reply lead, and what of', () => {
    const address = `page:rooms/booking?id=${id}`
    const { entries } = show([
      { says: calls('read_booking', { id }) },
      { says: answers('read_booking', BOOKING), artifact: { came: 'done' } },
      {
        says: writes(`见[预订详情](${address})。`),
        artifact: {
          links: {
            [address]: { page: 'rooms/booking', params: { id }, object: { type: 'booking', id } },
          },
        },
      },
    ])
    expect(entries[1]).toMatchObject({
      kind: 'text',
      links: [
        {
          address,
          page: 'rooms/booking',
          params: { id },
          object: { type: 'booking', id },
        },
      ],
    })
  })
})

describe('a card', () => {
  it('is drawn by the ability, or is a list of names and values', () => {
    expect(card({ detail: { history: ['周四'] } })).toMatchObject({
      note: '改到周五',
      undo: '可以再改回来',
      affects: null,
      choices: ['object', 'operation'],
      component: 'rooms/moved',
      card: { from: '周四', to: '周五' },
      facts: [],
      detail: true,
      by: null,
      grant: null,
      object: { version: '第 1 版' },
    })
    const release = {
      operation: 'rooms.booking.release',
      tool: 'release_booking',
      card: { time: '周四' },
    }
    expect(card(release)).toMatchObject({
      operation: '取消预订',
      // nobody can take it back, so it is asked about every time
      undo: null,
      choices: [],
      component: null,
      card: null,
      facts: [{ label: '时间', value: '周四' }],
      detail: false,
    })
    const invite = { operation: 'rooms.booking.invite', tool: 'invite_guests' }
    expect(card({ ...invite, card: { guests: ['甲'] } })).toMatchObject({
      affects: '会影响其他人',
      undo: '可以撤回邀请',
      choices: [],
    })
  })

  it('offers no choice about an object that does not exist yet', () => {
    const made = {
      operation: 'rooms.booking.book',
      tool: 'book_room',
      object: { type: 'booking', name: '二楼小会议室' },
      card: { time: '周五' },
    }
    expect(card(made)).toMatchObject({ choices: ['operation'], object: { id: null } })
  })

  it('waits only as long as somebody could decide on it', () => {
    for (const standing of [
      new Map(),
      new Map([['rooms.booking', { ...today, usable: false }]]),
      new Map([['rooms.booking', { ...today, allowed: false }]]),
      new Map([['rooms.booking', { ...today, conditions: 'tomorrow' }]]),
    ])
      expect(card({}, 'pending', { standing })).toMatchObject({ status: 'expired', choices: [] })
    // what is over stays what it was
    expect(card({}, 'declined', { standing: new Map() }).status).toBe('declined')
  })

  it('says how it ended and who let it through', () => {
    const at = '2026-12-23T00:00:00Z'
    const reason = { code: 'taken', details: null }
    expect(card({ reason, decision: { by: 'card', at } }, 'failed')).toMatchObject({
      status: 'failed',
      by: 'card',
      outcome: '这个时间已被占用',
      choices: [],
    })
    const grant = { scope: 'object' } as const
    const done = { decision: { by: 'card', at } as const, grant, result: { id, revision: 2 } }
    expect(card(done, 'done')).toMatchObject({ by: 'card', grant: 'object', outcome: null })
    expect(card({ ...done, grant: { ...grant, revokedAt: at } }, 'done').grant).toBeNull()
    const standing = new Map([['rooms.booking', { ...today, conditions: 'tomorrow' }]])
    expect(card(done, 'done', { standing }).grant).toBeNull()
  })

  it('stays readable without the ability it came from', () => {
    expect(card({}, 'done', { catalog: compileAbilities([]) })).toMatchObject({
      status: 'done',
      operation: '完成一项操作',
      // what the thing is called is not the ability's to say, and stays
      object: { name: '二楼小会议室', label: '预订', icon: 'calendar-clock' },
      component: null,
      facts: [],
    })
    // drawn by a component that would get what it does not know
    expect(card({ card: { other: 1 } })).toMatchObject({ component: null, card: null })
  })
})

describe('a card about several things', () => {
  const thing = (name: string, more: object = {}) => ({
    object: { type: 'booking', name, ...more },
  })
  const [small, large] = [thing('二楼小会议室'), thing('三楼大会议室')]
  const both = {
    operation: 'rooms.booking.book',
    tool: 'book_rooms',
    lines: [
      { ...small, card: { time: '周一', words: '周一订二楼' } },
      { ...large, card: { time: '周二', words: null } },
    ],
  } as const
  const several = (over: Parameters<typeof kept>[0] = {}, status = 'pending') =>
    show([
      {
        says: calls('book_rooms', {
          rooms: [{ room: '二楼小会议室', time: '周一' }],
          note: '两间都订',
        }),
      },
      {
        says: answers('book_rooms', { status: 'pending', change: 2 }),
        status,
        artifact: kept({ ...both, ...over }),
      },
    ])

  it('has a line for each, and what is said of all of them once', () => {
    expect(several().entries[0]).toMatchObject({
      operation: '预订会议室',
      note: '改到周五',
      component: 'rooms/booked',
      // for one of them alone nothing can be allowed
      choices: ['operation'],
      // but each may be decided on by itself, and this one was kept with nothing more to see
      apart: true,
      words: { allow: ['预订 1 间', '预订 2 间'], done: '已预订' },
      outcome: null,
      lines: [
        { ...small, card: { time: '周一' }, state: 'waiting', detail: false, outcome: null },
        { ...large, card: { time: '周二' }, state: 'waiting', detail: false, outcome: null },
      ],
    })
    const [first] = both.lines
    const odd = several({ lines: [first, { ...large, card: { other: 1 } }] })
    // one that nobody can read any more takes the drawing of all with it
    expect(odd.entries[0]).toMatchObject({ component: null, lines: [{ card: null }, {}] })
  })

  it('says what came of each, and which was in the way', () => {
    const [first, second] = both.lines
    const made = { type: 'booking', id, name: '二楼小会议室', version: '1' }
    const done = several(
      {
        lines: [
          { ...first, object: made, result: { id, revision: 1 } },
          { ...second, left: true },
        ],
      },
      'done',
    )
    expect(done.entries[0]).toMatchObject({
      outcome: null,
      lines: [
        { object: { id, version: '第 1 版' }, outcome: '第 1 版', state: 'done' },
        { object: { id: null }, outcome: null, state: 'left' },
      ],
    })
    expect(done.overview.results).toMatchObject([{ objects: [{ id }], note: '改到周五' }])
    const reason = { code: 'taken', details: null }
    expect(several({ reason: { ...reason, line: 2 } }, 'failed').entries[0]).toMatchObject({
      outcome: null,
      lines: [
        { state: null, outcome: null },
        { state: 'failed', outcome: '这个时间已被占用' },
      ],
    })
    // or it was none of them alone
    expect(several({ reason }, 'failed').entries[0]).toMatchObject({
      outcome: '这个时间已被占用',
      lines: [{ outcome: null }, { outcome: null }],
    })
  })

  it('says nothing where what is stored can no longer be read', () => {
    const { lines: _, ...rest } = kept(both)['change'] as Record<string, unknown>
    const row = {
      says: answers('book_rooms', { status: 'pending', change: 2 }),
      status: 'done',
      artifact: { ...kept(both), change: rest },
    }
    expect(show([{ says: calls('book_rooms', {}) }, row]).entries).toEqual([])
  })
})

describe('the overview', () => {
  const work: Work = {
    decisions: [{ statement: '哪一间？', evidence: '二楼的' }],
    sources: [{ type: 'file', id: 'f-1', name: '议程.txt' }],
    pending: [],
    carried: {
      goal: '安排周会',
      decisions: [{ statement: '几个人？', evidence: '12 人' }],
      sources: [],
      results: [
        {
          operation: 'rooms.booking.book',
          object: { type: 'booking', id: 'b-9', name: '三楼大会议室' },
          note: '周会用',
        },
        { operation: 'rooms.booking.book', object: { type: 'booking', id, name: '旧名字' } },
      ],
    },
  }

  it('has everything that was done, in order, with what was brought along', () => {
    const done = [{ note: '改到周五' }, { note: '再改到周六' }].flatMap((one) =>
      submitted(one, 'done'),
    )
    const { overview } = show([...done, ...submitted({}, 'declined')], { work })
    expect(overview).toMatchObject({
      goal: '安排周会',
      decisions: [{ statement: '几个人？' }, { statement: '哪一间？' }],
      sources: [{ icon: 'file-text', name: '议程.txt' }],
      results: [
        { operation: '预订会议室', objects: [{ id: 'b-9' }], note: '周会用' },
        { operation: '预订会议室', objects: [{ id, name: '旧名字' }], note: '' },
        { operation: '调整预订时间', objects: [{ id, name: '二楼小会议室' }], note: '改到周五' },
        { operation: '调整预订时间', objects: [{ id, name: '二楼小会议室' }], note: '再改到周六' },
      ],
      grants: [],
    })
  })

  it('is for what the person began with, as far as that fits', () => {
    const goal = (...said: readonly string[]) =>
      show(said.map((text) => ({ says: asks(text) }))).overview.goal
    expect(goal()).toBe('')
    expect(goal(' 改到周五 ', '算了')).toBe('改到周五')
    // it may be a whole document
    const long = goal('😀'.repeat(1001))
    expect([Array.from(long).length, long.endsWith('😀…')]).toEqual([1001, true])
  })

  it('lists what may go on without asking, for as long as it may', () => {
    const grants = (
      scope: 'object' | 'operation',
      more: Partial<Parameters<typeof project>[0]> = {},
      revokedAt?: string,
    ) =>
      show(submitted({ grant: { scope, ...(revokedAt ? { revokedAt } : {}) } }, 'done'), more)
        .overview.grants
    expect(grants('object')).toEqual([
      { change: 2, operation: '调整预订时间', object: '二楼小会议室' },
    ])
    expect(grants('operation')).toEqual([{ change: 2, operation: '调整预订时间', object: null }])
    expect(grants('operation', {}, 'now')).toEqual([])
    expect(grants('operation', { standing: new Map() })).toEqual([])
  })

  it('is not told twice: what the model was told is no entry', () => {
    const rows = submitted({ result: { id, revision: 2 } }, 'done')
    const told = outcome(changesIn(written(...rows))[0]!)
    const { entries } = show([...rows, { says: told.prompt, artifact: told.artifact }])
    expect(entries).toHaveLength(1)
  })
})
