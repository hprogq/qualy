import { describe, expect, it } from 'vitest'
import { axisOf } from '../src/client/desk/axis.ts'
import { inForceOf, reviewingEnds } from '../src/client/desk/stages.ts'
import { type OverviewDto, tasksOf, type TaskStage } from '../src/client/desk/tasks.ts'

import { speaks } from './support/speaks.ts'

// What waits on somebody in a round, and the axis its ends are marked on.

speaks('zh-CN')

const DAY = 86_400_000
const NOW = Date.parse('2026-05-10T00:00:00.000Z')
const at = (days: number) => new Date(NOW + days * DAY).toISOString()
const listed = (items: readonly string[]) => items.join('、')

const stage = (
  status: 'ended' | 'current' | 'future',
  from: string | null,
  over: object,
): TaskStage => ({
  displayName: 's',
  status,
  entry: { kind: from === null ? 'pending' : 'planned', at: from },
  scope: { items: null, participantsLimited: false, includesReader: null },
  submitting: false,
  reviewing: false,
  ...over,
})
const STAGES = [
  stage('current', at(-2), {
    submitting: true,
    reviewing: true,
    operations: ['assessment.entry.abandon'],
  }),
  stage('future', at(1), { reviewing: true }),
  stage('future', at(4), {}),
]

const DESK: OverviewDto = {
  participant: {
    unreadEntryIds: [],
    actions: [
      {
        kind: 'supplement',
        entryId: 'e1',
        itemId: 'i1',
        itemTitle: '竞赛',
        name: [{ label: null, value: '蓝桥杯' }],
        at: at(-1),
        who: null,
        summary: '请补充证书',
        dueAt: at(2),
      },
    ],
    drafts: [
      { entryId: 'e2', itemId: 'i2', itemTitle: '志愿服务', name: [], savedAt: at(-1), missing: 2 },
    ],
  },
  reviewer: {
    pendingCount: 9,
    steps: [
      {
        step: { label: '班级审核', nodeName: null, roleNames: [] },
        count: 9,
        items: [
          { title: '竞赛', count: 4 },
          { title: '志愿服务', count: 2 },
        ],
        itemCount: 4,
        waitingSince: at(-1.5),
      },
    ],
    answered: [
      {
        step: { label: null, nodeName: '一班', roleNames: ['班长'] },
        count: 1,
        claims: [{ who: '孙宇', itemTitle: '竞赛', name: [{ label: null, value: '数学建模' }] }],
      },
    ],
    judgedToday: 0,
  },
}

describe('what waits on somebody', () => {
  const read = (over: object = {}) =>
    tasksOf({ desk: DESK, alerts: null, stages: STAGES, now: NOW, listed, ...over })

  it('is one list over everything they are in the round, the nearest end first', () => {
    expect(
      read().map((task) => [task.key, task.dueAt === null ? null : (task.dueAt - NOW) / DAY]),
    ).toEqual([
      ['draft:e2', 1],
      ['supplement:e1', 2],
      ['review:0', 4],
      ['answered:0', null],
    ])
  })

  it('says what each is about and which it is of the reader’s', () => {
    const [draft, asked, review, answered] = read()
    // a claim that says nothing about itself is called by its question
    expect(draft).toMatchObject({
      title: '志愿服务',
      note: '还有 2 个必填字段未填写',
      droppable: true,
    })
    expect(asked).toMatchObject({ title: '蓝桥杯', where: '竞赛，本人申报', note: '请补充证书' })
    expect(review).toMatchObject({
      title: '9 条申报待审核',
      where: '班级审核',
      note: '竞赛 4 条，志愿服务 2 条，其他 2 个项目 3 条，最久已等待 1 天 12 小时',
    })
    expect(answered).toMatchObject({
      where: '一班 / 班长',
      note: '孙宇的数学建模',
      // back among what waits, narrowed to those something was added to
      to: { page: 'assessment/batch-reviews', search: { f: '{"round":["added"]}' } },
    })
    // somebody who is only a participant is not told whose claims theirs are
    expect(read({ desk: { ...DESK, reviewer: null } })[1]!.where).toBe('竞赛')
  })

  it('lets go of a draft that can no longer be handed in', () => {
    const over = [
      stage('ended', at(-5), { submitting: true }),
      stage('current', at(-1), { reviewing: true }),
    ]
    expect(read({ stages: over }).map((task) => task.kind)).not.toContain('draft')
    // and lets an ask be given up within its own time, whatever the stage says
    expect(read({ stages: over }).find((task) => task.kind === 'asked')!.droppable).toBe(true)
  })

  it('ends a reviewer’s work where the first stage that does not review begins', () => {
    expect(reviewingEnds(STAGES)).toBe(NOW + 4 * DAY)
    expect(reviewingEnds(STAGES.slice(0, 2))).toBeNull()
    expect(reviewingEnds([stage('current', at(-1), {})])).toBeNull()
  })
})

describe('the round as an axis', () => {
  const axis = (stages: readonly { name: string; from: number | null }[], over: object = {}) =>
    axisOf({
      stages,
      now: NOW,
      current: 1,
      dues: [],
      near: null,
      count: 84,
      wide: 9.2,
      today: '今天 5月10日',
      dayOf: (one) =>
        `${String(new Date(one).getUTCMonth() + 1)}月${String(new Date(one).getUTCDate())}日`,
      undated: (name) => `${name}，时间待定`,
      ...over,
    })
  const ROUND = [
    { name: '填报', from: NOW - 5 * DAY },
    { name: '审核', from: NOW - 1 * DAY },
    { name: '申诉', from: NOW + 3 * DAY },
    { name: '公示', from: null },
  ]

  it('draws what is behind, what is left of the stage in force, and what is ahead', () => {
    const { pieces } = axis(ROUND)
    expect(pieces).toHaveLength(84)
    const tones = pieces.map((piece) => piece.tone)
    expect([...new Set(tones)]).toEqual(['past', 'now', 'ahead'])
    // each stage begins at a piece that stands out
    expect(pieces.filter((piece) => piece.tall)).toHaveLength(3)
  })

  it('keeps an afternoon to be seen beside half a year', () => {
    const { pieces } = axis([
      { name: '预填', from: NOW - 180 * DAY },
      { name: '提交', from: NOW - 0.2 * DAY },
      { name: '归档', from: NOW + 0.3 * DAY },
    ])
    const starts = pieces.flatMap((piece, index) => (piece.tall ? [index] : []))
    expect(starts).toHaveLength(3)
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(6)
  })

  it('marks each end, and stands the others back from the one the reader is at', () => {
    const dues = [NOW + 1 * DAY, NOW + 2 * DAY]
    expect(axis(ROUND, { dues }).pieces.filter((piece) => piece.tone === 'due')).toHaveLength(2)
    const near = axis(ROUND, { dues, near: dues[0] }).pieces.map((piece) => piece.tone)
    expect(near.filter((tone) => tone === 'due')).toHaveLength(1)
    expect(near.filter((tone) => tone === 'other-due')).toHaveLength(1)
  })

  it('names a stage only where that has room, the one in force before all others', () => {
    const { names, days } = axis(ROUND)
    // the last has no time yet, and room for its name but not for that
    expect(names.map((word) => word.text)).toEqual(['填报', '审核', '申诉', '公示'])
    expect(axis(ROUND.toSpliced(2, 1)).names.map((word) => word.text)).toEqual([
      '填报',
      '审核',
      '公示，时间待定',
    ])
    expect(names.filter((word) => word.strong).map((word) => word.text)).toEqual(['审核'])
    expect(days.map((word) => word.text)).toContain('今天 5月10日')
    for (const words of [names, days])
      for (const [index, word] of words.entries()) {
        const next = words[index + 1]
        if (next !== undefined) expect(word.to).toBeLessThanOrEqual(next.from)
      }
    const crowded = axis(ROUND, { count: 24, wide: 7 }).names.map((word) => word.text)
    expect(crowded).toContain('审核')
    expect(crowded.length).toBeLessThan(4)
  })

  it('says how much of a stage has gone only where it has both ends', () => {
    const flow = (at: number | null, until: number | null) =>
      [{ id: '1', name: 's', status: 'current', at, until }] as never
    expect(inForceOf(flow(NOW - DAY, NOW + 3 * DAY), NOW).spent).toBe(0.25)
    expect(inForceOf(flow(NOW - DAY, null), NOW).spent).toBeNull()
    expect(inForceOf([], NOW)).toMatchObject({ index: -1, stage: null })
  })
})
