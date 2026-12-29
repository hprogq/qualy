import { describe, expect, it } from 'vitest'
import { blocksOf, figuresIn, seenOf, tableOf } from '../src/charters/clause-parts.ts'
import { labelled } from '../src/charters/labels.ts'
import {
  addAfter,
  arrange,
  leave,
  mayMerge,
  mayMove,
  merge,
  move,
  putBack,
  settle,
  split,
  turn,
  write,
} from '../src/client/charter/text/acts.ts'
import { doubtsAt, spanOf } from '../src/client/charter/text/doubts.ts'
import { seatsOf } from '../src/client/charter/text/layout.ts'
import { isLoose, paragraphsOn } from '../src/client/charter/text/paragraphs.ts'
import { newRow, type Row, sameText, sentOf, type Text } from '../src/client/charter/text/state.ts'
import { createTextStore } from '../src/client/charter/text/store.ts'
import type { Doubt } from '../src/client/api.ts'

// What somebody can do to the text of a charter on their page, each act as a
// new text out of the one there was.

const row = (
  uid: string,
  depth: number,
  label: string,
  body: string,
  more: Partial<Row> = {},
): Row => ({
  ...newRow({ depth, label, body, lines: [`1-${uid}`], origin: 'file' }),
  uid,
  id: `id-${uid}`,
  ...more,
})
const TEXT: Text = {
  rows: [
    row('1', 0, '第一章', '', { kind: 'section', topic: '计分' }),
    row('2', 1, '第一条', '加分标准如下：'),
    row('3', 2, '（一）', '国家级加 3 分；'),
    row('4', 2, '（二）', '省级加 2 分。'),
    row('5', 1, '第二条', '加分不累计。同一事项取最高分。'),
  ],
  dropped: [],
  arranged: false,
}
const set = (...uids: readonly string[]) => new Set(uids)
const shape = ({ rows }: Text) =>
  rows.map(
    ({ depth, kind, label, topic, body }) =>
      `${'.'.repeat(depth)}${kind === 'section' ? '#' : ''}${[label, topic, body].filter(Boolean).join(' ')}`,
  )

describe('the level of clauses', () => {
  it('is changed for several at once, each with what stands under it', () => {
    expect(shape(move(TEXT, set('5'), 1)).at(-1)).toBe('..第二条 加分不累计。同一事项取最高分。')
    expect(shape(move(TEXT, set('2'), -1)).slice(1, 4)).toEqual([
      '第一条 加分标准如下：',
      '.（一） 国家级加 3 分；',
      '.（二） 省级加 2 分。',
    ])
    // what stands under one that is chosen goes with it, and not once more by itself
    expect(shape(move(TEXT, set('2', '3'), -1))).toEqual(shape(move(TEXT, set('2'), -1)))
  })

  it('is not changed to where nothing can stand', () => {
    expect(mayMove(TEXT, set('3'), 1)).toBe(false)
    expect(mayMove(TEXT, set('4'), 1)).toBe(true)
    expect(mayMove(TEXT, set('1'), -1)).toBe(false)
    // one that comes to nothing is no act
    expect(move(TEXT, set('3'), 1)).toBe(TEXT)
  })
})

describe('clauses that are one, and one that is two', () => {
  it('are put together with the one before, or several into the first of them', () => {
    expect(shape(merge(TEXT, set('4'))).slice(1)).toEqual([
      '.第一条 加分标准如下：',
      '..（一） 国家级加 3 分；\n（二）省级加 2 分。',
      '.第二条 加分不累计。同一事项取最高分。',
    ])
    const one = merge(TEXT, set('3', '4'))
    expect(one.rows).toHaveLength(4)
    expect(one.rows[2]!.lines).toEqual(['1-3', '1-4'])
    // a sentence that was broken off goes on where it stopped
    const broken = write(TEXT, '3', { body: '国家级加' })
    expect(merge(write(broken, '4', { label: '', body: '3 分；' }), set('4')).rows[2]!.body).toBe(
      '国家级加3 分；',
    )
    expect(mayMerge(TEXT, set('1'))).toBe(false)
  })

  it('leave what stood under them under what they are a part of now', () => {
    const next = merge(TEXT, set('2'))
    expect(shape(next).slice(0, 2)).toEqual([
      '#第一章 计分第一条 加分标准如下：',
      '.（一） 国家级加 3 分；',
    ])
  })

  it('are cut apart where somebody says, each with the lines it stands on', () => {
    const own = row('5', 1, '第二条', '加分不累计。2. 同一事项取最高分。', {
      lines: ['1-5', '1-6'],
    })
    const lines = new Map([
      ['1-5', '第二条 加分不累计。'],
      ['1-6', '2. 同一事项取最高分。'],
    ])
    const { text, made } = split(
      { rows: [own], dropped: [], arranged: false },
      '5',
      '加分不累计。'.length,
      (line) => lines.get(line),
    )
    expect(shape(text)).toEqual(['第二条 加分不累计。', '2. 同一事项取最高分。'])
    expect(text.rows.map(({ lines: at }) => at)).toEqual([['1-5'], ['1-6']])
    expect(text.rows[1]!.uid).toBe(made)
    // nothing before it, or after it
    expect(split(text, '5', 0, () => undefined).made).toBeNull()
  })
})

describe('the number of what is cut off a clause', () => {
  it('is one that others are counted by, or one that is nothing else', () => {
    expect(labelled('2. 同一事项取最高分。')).toEqual({ label: '2.', body: '同一事项取最高分。' })
    expect(labelled('（三）弄虚作假的。')).toEqual({ label: '（三）', body: '弄虚作假的。' })
    expect(labelled('校级加 1 分。')).toEqual({ label: '', body: '校级加 1 分。' })
    expect(labelled('3 个工作日内提交。').label).toBe('')
    expect(labelled('3 Records are kept.', ['1', '2']).label).toBe('3')
    expect(labelled('第三条 另行通知。', ['第一条', '第二条'])).toEqual({
      label: '第三条',
      body: '另行通知。',
    })
    expect(labelled('Article 3 Records are kept.').label).toBe('')
    expect(labelled('Article 3 Records are kept.', ['Article 1']).label).toBe('Article 3')
  })
})

describe('what is left out', () => {
  it('goes with all that stands under it, and comes back as it stood', () => {
    const left = leave(TEXT, set('2'))
    expect(shape(left)).toEqual(['#第一章 计分', '.第二条 加分不累计。同一事项取最高分。'])
    expect(left.dropped[0]).toMatchObject({
      why: 'removed',
      lines: ['1-2', '1-3', '1-4'],
      text: '第一条 加分标准如下：\n（一）国家级加 3 分；\n（二）省级加 2 分。',
    })
    const back = putBack(left, [0])
    expect(shape(back)).toEqual(shape(TEXT))
    expect(back.dropped).toEqual([])
  })

  it('comes back as a clause of its own where nobody says what it was', () => {
    const text: Text = {
      rows: TEXT.rows.map((one) => ({ ...one, lines: [`2-${one.uid}`] })),
      dropped: [
        { why: 'furniture', lines: ['1-1'], text: '学生手册' },
        { why: 'furniture', lines: ['2-9'], text: '- 2 -' },
      ],
      arranged: false,
    }
    expect(shape(putBack(text, [0]))[0]).toBe('学生手册')
    // after the last clause that stands before it in the file
    expect(shape(putBack(text, [1])).at(-1)).toBe('.- 2 -')
  })
})

describe('a clause and a heading', () => {
  it('are turned into one another, but no clause in a clause into a heading', () => {
    const turned = turn(TEXT, '2')
    expect(shape(turned)[1]).toBe('.#第一条 加分标准如下')
    expect(shape(turn(turned, '2'))[1]).toBe('.第一条 加分标准如下')
    expect(turn(TEXT, '3')).toBe(TEXT)
  })

  it('may be added after another with all that stands under it', () => {
    const { text, made } = addAfter(TEXT, '2')
    expect(text.rows.findIndex(({ uid }) => uid === made)).toBe(4)
    expect(text.rows[4]).toMatchObject({ depth: 1, id: null, origin: 'written' })
    expect(addAfter({ rows: [], dropped: [], arranged: false }, null).text.rows).toHaveLength(1)
  })
})

describe('what is sent of a text', () => {
  it('is every clause in its order, and those nobody touched by their ids alone', () => {
    const next = write(TEXT, '4', { body: '省级加 1 分。' })
    const { clauses } = sentOf(next, TEXT)
    expect(clauses.map((one) => ('kind' in one ? one.body : one.id))).toEqual([
      'id-1',
      'id-2',
      'id-3',
      '省级加 1 分。',
      'id-5',
    ])
    expect(sameText(TEXT, write(next, '4', { body: '省级加 2 分。' }))).toBe(true)
  })

  it('is nothing any more once it is kept, however far it is gone back', () => {
    const store = createTextStore(TEXT, { editionId: 'e', revision: 1 })
    let made = ''
    store.act((text) => {
      const done = addAfter(text, '5')
      made = done.made
      return write(done.text, made, { body: '新增的条款。' })
    })
    expect(store.get()).toMatchObject({ unsaved: true, undoable: true })
    const { of } = store.sent()
    store.keep(of, [...TEXT.rows.map(({ id }) => id!), 'id-6'], { editionId: 'e', revision: 2 })
    expect(store.get().unsaved).toBe(false)
    expect(store.stand()).toEqual({ editionId: 'e', revision: 2 })
    expect(store.get().text.rows.at(-1)).toMatchObject({ uid: made, id: 'id-6' })
    store.undo()
    expect(store.get()).toMatchObject({ unsaved: true, redoable: true })
    store.redo()
    expect(store.get().unsaved).toBe(false)
  })
})

describe('a place that was read in two ways', () => {
  const doubt = (more: Partial<Doubt> = {}): Doubt => ({
    id: 'd',
    page: 1,
    line: '1-4',
    before: '省级加 ',
    after: ' 分。',
    readings: ['2', '7'],
    settled: null,
    ...more,
  })

  it('is found in its own line, however often the same words stand around it', () => {
    expect(doubtsAt(TEXT.rows, [doubt()]).get('4')).toEqual([
      { doubt: doubt(), uid: '4', on: 'body', from: 4, to: 5 },
    ])
    const twice = '省级加 2 分。校级也省级加 2 分。'
    expect(spanOf(twice, doubt())).toBeNull()
    expect(spanOf(`${twice}省级加 2 分。`, doubt(), '校级也省级加 2 分。')).toEqual({
      from: 15,
      to: 16,
    })
  })

  it('is written into the clause it stands in once somebody says what it is', () => {
    expect(settle(TEXT, doubt(), '7').rows[3]!.body).toBe('省级加 7 分。')
    expect(settle(TEXT, doubt({ line: '9-9' }), '7')).toBe(TEXT)
    const headed: Text = { ...TEXT, rows: [{ ...TEXT.rows[0]!, topic: '计分（2 类）' }] }
    const own = doubt({ line: '1-1', before: '计分（', after: ' 类）' })
    expect(settle(headed, own, '3').rows[0]!.topic).toBe('计分（3 类）')
    expect(doubtsAt(headed.rows, [own]).get('1')![0]).toMatchObject({ on: 'topic' })
  })
})

describe('points a model made of the paragraphs of a file', () => {
  const said = (uid: string, body: string) => row(uid, 0, '', body)
  const TALK: Text = {
    rows: [
      said('1', '下午碰头的时候意见基本一致，我整理一下。'),
      said('2', '时长以系统里的记录为准，系统外的活动要有盖章的证明。'),
      said('3', '同一次活动又有记录又交了证明的，只算一次。'),
    ],
    dropped: [],
    arranged: false,
  }
  const POINTS = [
    { body: '时长以系统记录为准；系统外的活动须提供盖章的证明。', lines: ['1-2'] },
    { body: '同一次活动只计算一次。', lines: ['1-3'] },
  ]

  it('take the place of those, with numbers of their own, and give it back', () => {
    const store = createTextStore(TALK, { editionId: 'e', revision: 3 })
    store.act((text) => arrange(text, POINTS))
    const { text } = store.get()
    expect(shape(text)).toEqual([
      '1. 时长以系统记录为准；系统外的活动须提供盖章的证明。',
      '2. 同一次活动只计算一次。',
    ])
    expect(text.dropped).toMatchObject([{ why: 'arranged', lines: ['1-1', '1-2', '1-3'] }])
    expect(sentOf(text, TALK)).toMatchObject({
      clauses: [
        { id: null, label: '1.', drafted: true, lines: ['1-2'] },
        { id: null, label: '2.', drafted: true, lines: ['1-3'] },
      ],
      arranged: true,
    })
    store.undo()
    expect(store.get().text).toBe(TALK)
  })

  it('leave what has a number where it is, and take the place of earlier ones', () => {
    const once = arrange(
      { ...TALK, rows: [...TALK.rows, row('4', 0, '第一条', '本说明自发布之日起施行。')] },
      POINTS,
    )
    // where something has a number already they have none that could be taken for one of those
    expect(shape(once)).toEqual([
      '时长以系统记录为准；系统外的活动须提供盖章的证明。',
      '同一次活动只计算一次。',
      '第一条 本说明自发布之日起施行。',
    ])
    const twice = arrange(once, POINTS.slice(1))
    expect(shape(twice)).toEqual(['同一次活动只计算一次。', '第一条 本说明自发布之日起施行。'])
    // the paragraphs were left out once, and are not again
    expect(twice.dropped).toHaveLength(1)
  })

  it('are of the paragraphs whose lines they have, in a text that has no other numbers', () => {
    const paragraphs = TALK.rows.map(({ uid, lines, body }, at) => ({
      id: `1-${uid}`,
      path: '',
      seat: at + 1,
      lines,
      text: body,
    }))
    expect(paragraphsOn(paragraphs, ['1-2', '1-3']).map(({ seat }) => seat)).toEqual([2, 3])
    expect(isLoose(TALK, paragraphs)).toBe(true)
    expect(isLoose(arrange(TALK, POINTS), paragraphs)).toBe(false)
  })
})

describe('where clauses stand on the page', () => {
  it('is alike for those side by side, and further in for what stands in them', () => {
    const seats = seatsOf(TEXT.rows)
    expect(seats.map(({ deep }) => deep)).toEqual([0, 0, 1, 1, 0])
    expect(seats[1]).toEqual(seats[4])
    expect(seats[2]!.from).toBe(seats[1]!.from + seats[1]!.room)
    // an article stands alike in every chapter, whatever numbers that one has
    expect(seatsOf([...TEXT.rows, row('6', 1, '第十二条', '')])[1]!.room).toBeGreaterThan(
      seats[1]!.room,
    )
  })
})

describe('a table in a clause', () => {
  const rows = [
    ['项目', '项目', '主持人', '参与人'],
    ['项目', '项目', '第一', '第一'],
    ['论文类', '核心刊物', '5.0', '5.0'],
    ['论文类', '普通', '3.0', '2.0'],
    ['专利成果', '专利成果', '2.0', '1.0'],
    ['合格', '合格', '1.0', '1.0'],
  ]

  it('is drawn with the cells that are one as one', () => {
    expect(
      seenOf(rows).map((cells) =>
        cells.map((one) => (one === null ? '' : `${one.text}${one.across}x${one.down}`)).join(' '),
      ),
    ).toEqual([
      '项目2x2  主持人1x1 参与人1x1',
      '  第一2x1 ',
      '论文类1x2 核心刊物1x1 5.01x1 5.01x1',
      ' 普通1x1 3.01x1 2.01x1',
      '专利成果2x1  2.01x1 1.01x1',
      '合格2x1  1.01x1 1.01x1',
    ])
    expect([...figuresIn(rows)]).toEqual([2, 3])
  })

  it('may be nothing but its head', () => {
    expect(seenOf(rows.slice(0, 1))).toEqual([
      [
        { text: '项目', across: 2, down: 1 },
        null,
        { text: '主持人', across: 1, down: 1 },
        { text: '参与人', across: 1, down: 1 },
      ],
    ])
    expect(seenOf([])).toEqual([])
  })

  it('is written on by itself among the paragraphs around it', () => {
    const body = `标准如下：\n${tableOf(rows.slice(2, 4))}\n未列明的不计分。`
    const blocks = blocksOf(body)
    expect(blocks.map(({ kind }) => kind)).toEqual(['text', 'table', 'text'])
    for (const { from, to } of blocks) expect(body.slice(from, to)).not.toMatch(/^\n|\n$/u)
    const [, table] = blocks
    expect(table?.kind === 'table' && table.rows).toEqual(rows.slice(2, 4))
    // strokes and breaks in a cell are kept apart from those of the table
    const odd = [['一级|特级', '3\n上限']]
    expect(blocksOf(tableOf(odd))[0]).toMatchObject({ rows: odd })
  })
})
