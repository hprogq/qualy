import { describe, expect, it } from 'vitest'
import { reviewingEnds } from '../src/client/desk/stages.ts'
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
