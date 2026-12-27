import { describe, expect, it } from 'vitest'
import { claimStateOf, ringOf, handPathOf } from '../src/client/claims/model.ts'
import type { Claim } from '../src/client/claims/model.ts'
import { type FilingStage, windowOf } from '../src/client/claims/own/window.ts'
import type { ItemDto } from '../src/client/entry/model.ts'
import { partsOf } from '../src/client/mine/parts.ts'
import { roomsOf, treeOf } from '../src/client/mine/tree.ts'

import { speaks } from './support/speaks.ts'

// What the page of claims says of them, worked out away from its drawing:
// which state each is in, how its ring is filled, which part of the list it
// stands in and where its question is in the contents.

speaks('zh-CN')

const entry = (over: object = {}) =>
  ({ status: 'draft', supplement: null, reviseBy: null, openRound: null, ...over }) as never

describe('the state of a claim', () => {
  it('waits on its owner while it is asked about or was sent back, a revision begun included', () => {
    expect(claimStateOf(entry({ status: 'in_review', supplement: {} }))).toBe('todo')
    expect(claimStateOf(entry({ status: 'needs_revision' }))).toBe('todo')
    expect(claimStateOf(entry({ reviseBy: '2026-05-01T00:00:00Z' }))).toBe('todo')
    expect(claimStateOf(entry())).toBe('draft')
  })

  it('is out with the reviewers again while a decision on it is contested', () => {
    expect(claimStateOf(entry({ status: 'approved' }))).toBe('settled')
    expect(claimStateOf(entry({ status: 'rejected' }))).toBe('refused')
    for (const status of ['approved', 'rejected', 'in_review'])
      expect(claimStateOf(entry({ status, openRound: { origin: 'appeal' } }))).toBe('review')
    // given up it is over, whatever was running on it
    expect(claimStateOf(entry({ status: 'voided', supplement: {} }))).toBe('gone')
  })

  it('fills its ring by the steps behind it, and never draws one without a piece', () => {
    expect(ringOf('review', { done: 1, total: 3 }).pieces).toEqual(['ink', 'past', 'ahead'])
    expect(ringOf('todo', { done: 0, total: 2 })).toMatchObject({
      pieces: ['due', 'ahead'],
      mark: 'due',
    })
    // the step that refused it is one it has been through
    expect(ringOf('refused', { done: 1, total: 3 }).pieces).toEqual(['past', 'ahead', 'ahead'])
    expect(ringOf('settled', { done: 2, total: 2 }).pieces).toEqual(['settled', 'settled'])
    // recorded by the office, or passed without a round: one whole ring
    expect(ringOf('settled', null).pieces).toEqual(['settled'])
    expect(ringOf('settled', { done: 0, total: 0 }).pieces).toEqual(['settled'])
    expect(ringOf('draft', null)).toEqual({ pieces: [], mark: undefined, faint: true })
  })
})

const stage = (
  status: 'ended' | 'current' | 'future',
  at: string | null,
  submitting: boolean,
  over: object = {},
): FilingStage => ({
  displayName: 's',
  status,
  entry: { kind: at === null ? 'pending' : 'planned', at },
  submitting,
  scope: { items: null, participantsLimited: false, includesReader: null },
  ...over,
})

describe('how long a question takes claims', () => {
  const T = (day: number) => `2026-05-${String(day).padStart(2, '0')}T00:00:00.000Z`

  it('runs over neighbouring stages that take them, to where the first that does not begins', () => {
    expect(
      windowOf(
        [
          stage('ended', T(1), true),
          stage('current', T(2), true),
          stage('future', T(5), true),
          stage('future', T(9), false),
        ],
        'a',
      ),
    ).toEqual({ kind: 'open', until: Date.parse(T(9)) })
    expect(windowOf([stage('current', T(2), true)], 'a')).toEqual({ kind: 'open', until: null })
  })

  it('is ahead, or over, where the stage in force takes none', () => {
    const later = [
      stage('current', T(2), false),
      stage('future', T(5), true),
      stage('future', T(9), false),
    ]
    expect(windowOf(later, 'a')).toEqual({
      kind: 'ahead',
      from: Date.parse(T(5)),
      until: Date.parse(T(9)),
    })
    expect(windowOf([stage('ended', T(1), true), stage('current', T(2), false)], 'a')).toEqual({
      kind: 'over',
    })
  })

  it('goes by whom and what a stage admits', () => {
    const only = { items: [{ id: 'b' }], participantsLimited: false, includesReader: null }
    expect(windowOf([stage('current', T(2), true, { scope: only })], 'a').kind).toBe('over')
    expect(windowOf([stage('current', T(2), true, { scope: only })], 'b').kind).toBe('open')
    const others = { items: null, participantsLimited: true, includesReader: false }
    expect(windowOf([stage('current', T(2), true, { scope: others })], 'b').kind).toBe('over')
  })

  it('gives neighbouring questions each their own end, and makes none up', () => {
    const only = { items: [{ id: 'a' }], participantsLimited: false, includesReader: null }
    const stages = [
      stage('current', T(2), true),
      stage('future', T(5), true, { scope: only }),
      stage('future', T(7), false),
    ]
    expect(windowOf(stages, 'a')).toEqual({ kind: 'open', until: Date.parse(T(7)) })
    expect(windowOf(stages, 'b')).toEqual({ kind: 'open', until: Date.parse(T(5)) })
    // the next has no time yet, or does not say what it takes
    const unsaid = { ...stage('future', T(5), false), submitting: undefined }
    for (const next of [stage('future', null, false), unsaid])
      expect(windowOf([stage('current', T(2), true), next], 'a')).toEqual({
        kind: 'open',
        until: null,
      })
  })
})

const item = (id: string, group: string, over: object = {}): ItemDto =>
  ({
    id,
    title: `题 ${id}`,
    scoreGroupId: group,
    itemType: 'evidence',
    status: 'active',
    maxEntries: 5,
    currentRevision: {
      entryChannels: ['participant'],
      formConfig: { fields: [{ key: 'title', type: 'text', label: '名称', required: true }] },
    },
    ...over,
  }) as never

const claim = (id: string, of: ItemDto, state: Claim['state'], over: object = {}): Claim =>
  ({
    id,
    item: of,
    path: [],
    state,
    name: [{ label: null, value: `申报 ${id}` }],
    course: null,
    fresh: false,
    worth: null,
    entry: {
      id,
      supplement: null,
      refusal: null,
      recognition: null,
      reviseBy: null,
      createdAt: '2026-05-01T00:00:00.000Z',
      currentRevision: { payload: { title: `申报 ${id}` }, createdAt: '2026-05-01T00:00:00.000Z' },
      capabilities: { edit: { state: 'available' } },
      ...over,
    },
  }) as never

describe('the parts of the list', () => {
  const a = item('a', 'g1')
  const b = item('b', 'g1')
  const claims = [
    claim('late', a, 'todo', { reviseBy: '2026-05-20T00:00:00.000Z' }),
    claim('soon', a, 'todo', { reviseBy: '2026-05-10T00:00:00.000Z' }),
    claim('unset', a, 'todo'),
    claim('old', b, 'settled', { recognition: { createdAt: '2026-05-02T00:00:00.000Z' } }),
    claim('new', b, 'settled', { recognition: { createdAt: '2026-05-04T00:00:00.000Z' } }),
    { ...claim('unseen', b, 'settled'), fresh: true },
    claim('gone', b, 'gone'),
  ]
  const none = { find: '', only: null, among: null, news: new Set(['unseen']) }
  const said = (query: Parameters<typeof partsOf>[2]) =>
    partsOf(claims, [], query).map((part) => [part.state, part.claims.map((one) => one.id)])

  it('puts what ends first at the top, and what is new before what is old', () => {
    expect(said(none)).toEqual([
      ['todo', ['soon', 'late', 'unset']],
      ['settled', ['unseen', 'new', 'old']],
    ])
  })

  it('narrows by state, by what is new, and by every word somebody types', () => {
    expect(said({ ...none, only: 'settled' })).toHaveLength(1)
    expect(said({ ...none, among: new Set(['unseen']) })).toEqual([['settled', ['unseen']]])
    expect(said({ ...none, find: '题 a  申报 soon' })).toEqual([['todo', ['soon']]])
    expect(said({ ...none, find: 'nothing' })).toEqual([])
  })
})

describe('the questions as contents', () => {
  const group = (id: string, parentGroupId: string | null) => ({ id, parentGroupId, name: id })
  const groups = [
    group('paper', null),
    group('study', 'paper'),
    group('works', 'paper'),
    group('papers', 'works'),
    group('journals', 'papers'),
    group('talks', 'papers'),
    group('empty', 'paper'),
  ]
  const recorded = { currentRevision: { entryChannels: ['administrative'], formConfig: null } }
  const items = [
    item('q1', 'study'),
    item('grade', 'study', recorded),
    item('q2', 'journals'),
    item('q3', 'talks'),
    item('base', 'talks', { itemType: 'constant' }),
    item('lost', 'nowhere'),
  ]
  const standing = {
    total: '0',
    lines: [],
    groups: groups.map((one) => ({
      groupId: one.id,
      parentGroupId: one.parentGroupId,
      name: one.name,
      itemsTotal: '0',
      childrenTotal: '0',
      raw: '0',
      final: one.id === 'journals' ? '5.00' : '1.00',
      cap: one.id === 'papers' ? null : '5.00',
      floor: null,
    })),
  }
  const tree = treeOf({ items, groups, claims: [], standing })
  const drawn = (lines: (typeof tree)[number]['lines']) =>
    lines.map((line) =>
      line.kind === 'item'
        ? `${' '.repeat(line.depth)}${line.item.id}`
        : `${' '.repeat(line.depth)}[${line.name}${line.full ? ' full' : ''}]`,
    )

  it('lifts away a group round the whole paper, and leaves out one with no questions', () => {
    // the question whose group never came stands by itself, and keeps the paper's own heading
    expect(tree.map((section) => section.name)).toEqual(['', 'paper'])
    const without = treeOf({
      items: items.filter((one) => one.id !== 'lost'),
      groups,
      claims: [],
      standing,
    })
    expect(without.map((section) => section.name)).toEqual(['study', 'works'])
    expect(drawn(without[0]!.lines)).toEqual(['q1'])
    expect(without[0]!.others.map((line) => line.item.id)).toEqual(['grade'])
    // `works` holds nothing but `papers`: what is under it is told as it is
    expect(drawn(without[1]!.lines)).toEqual([
      '[papers]',
      ' [journals full]',
      '  q2',
      ' [talks]',
      '  q3',
    ])
    expect(without[1]!.others.map((line) => line.item.id)).toEqual(['base'])
  })

  it('names the groups that hold a question to a limit, the nearest first', () => {
    expect(roomsOf(items[2]!, groups, standing).map((room) => room.name)).toEqual([
      'journals',
      'works',
    ])
    expect(roomsOf(items[5]!, groups, standing)).toEqual([])
  })
})

describe('what stands under the name of a question in the hand', () => {
  const group = (id: string, name: string, parentGroupId: string | null) =>
    ({ id, name, parentGroupId }) as never
  const groups = [group('whole', '综合测评', null), group('part', '学业成绩', 'whole')]
  const under = (title: string) => handPathOf({ title, scoreGroupId: 'part' }, groups)

  it('is the groups it is in, the name being said over it', () => {
    expect(under('平均学分绩')).toBe('综合测评 / 学业成绩')
    // letters are narrower, and more of them go into the head
    expect(under('National English contest, final round')).toBe('综合测评 / 学业成绩')
  })

  it('ends in the name where the head may have cut that short', () => {
    const long = '以第一作者或通讯作者身份在核心期刊上公开发表的学术论文'
    expect(under(long)).toBe(`综合测评 / 学业成绩 / ${long}`)
  })
})
