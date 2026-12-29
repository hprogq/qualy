import { describe, expect, it } from 'vitest'
import { fieldTableOf } from '../src/client/claims/sheet/fields.ts'
import {
  foldedOf,
  type HistoryDto,
  trailOf,
  type TrailRow,
} from '../src/client/claims/sheet/trail.ts'

import { SUBJECT_EXCLUDED } from '../src/entry/exclusion.ts'
import { speaks } from './support/speaks.ts'

// A claim's way through its reviews, and its form read back beside what it
// was determined as.

speaks('zh-CN')

type Round = HistoryDto['rounds'][number]
const listed = (items: readonly string[]) => items.join('、')
const AT = (day: number, hour = 0) =>
  `2026-05-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`

const FORM = {
  fields: [
    { id: 'f1', key: 'title', type: 'text', label: '名称' },
    {
      id: 'f2',
      key: 'level',
      type: 'choice',
      label: '级别',
      options: [
        { value: 'p', label: '省部级' },
        { value: 'c', label: '市级' },
      ],
    },
    { id: 'f3', key: 'proof', type: 'attachment', label: '证书' },
  ],
}
const version = (id: string, payload: object) =>
  ({ id, payload, formConfig: FORM }) as unknown as HistoryDto['revisions'][number]
const said = (id: string, kind: string, at: string, over: object = {}) =>
  ({
    id,
    kind,
    at,
    route: 'normal',
    stageId: 's1',
    actorName: null,
    byRound: false,
    reason: null,
    comment: null,
    ...over,
  }) as Round['events'][number]
const step = (stageId: string, label: string | null, state: string) =>
  ({
    route: 'normal',
    stageId,
    label,
    nodeName: '一班',
    roleNames: ['班长'],
    state,
    at: null,
  }) as Round['steps'][number]
const round = (no: number, over: object): Round =>
  ({
    id: `r${String(no)}`,
    roundNo: no,
    state: 'completed',
    outcome: 'rejected',
    revisionId: `v${String(no)}`,
    origin: 'initial',
    effect: null,
    submittedAt: AT(no),
    completedAt: AT(no, 5),
    steps: [],
    events: [],
    supplements: [],
    waitingSince: null,
    expectedAt: null,
    ...over,
  }) as unknown as Round
const account = (over: Partial<HistoryDto>): HistoryDto =>
  ({ rounds: [], events: [], revisions: [], reviewersShown: false, ...over }) as HistoryDto

const drawn = (rows: readonly TrailRow[]) => rows.map((row) => `${row.mark} ${row.title}`)

describe('the way a claim went', () => {
  const twice = account({
    revisions: [
      version('v1', { title: '竞赛', level: 'p', proof: ['1'] }),
      version('v2', { title: '竞赛', level: 'c', proof: ['1', '2'] }),
    ],
    rounds: [
      round(1, {
        steps: [step('s1', '班级审核', 'done'), step('s2', '辅导员确认', 'ahead')],
        events: [
          said('1', 'submitted', AT(1)),
          said('2', 'rejected', AT(1, 5), { reason: '级别不符', comment: '证书为市级' }),
        ],
      }),
      round(2, {
        state: 'active',
        outcome: null,
        completedAt: null,
        steps: [
          step('s1', '班级审核', 'done'),
          step('s2', null, 'current'),
          step('s3', '学院审定', 'ahead'),
        ],
        events: [
          said('3', 'submitted', AT(2)),
          said('4', 'supplement-requested', AT(2, 1)),
          said('5', 'supplement-submitted', AT(2, 2)),
          said('6', 'stage-skipped', AT(2, 2)),
          said('7', 'approved', AT(2, 3), { actorName: '王老师' }),
        ],
        supplements: [
          {
            status: 'answered',
            instructions: '请上传原件',
            requirements: [
              { key: 'a', label: '原件', kind: 'file', required: true },
              { key: 'b', label: '说明', kind: 'text', required: false },
            ],
            response: { payload: { a: ['x', 'y'], b: '见附件' } },
          },
        ],
      }),
    ],
  })

  it('tells each round, the latest first, and what is ahead only of that one', () => {
    const [latest, first] = trailOf(twice, listed, 'zh-CN')
    expect(latest!.round).toMatchObject({ no: 2, open: true })
    expect(drawn(latest!.rows)).toEqual([
      'sent 提交',
      'asked 班级审核',
      'sent 提交补充材料',
      'passed 班级审核',
      // a step nobody named is called by who holds it where
      'now 一班 / 班长',
      'ahead 学院审定',
    ])
    expect(first!.round).toMatchObject({ no: 1, open: false })
    expect(drawn(first!.rows)).toEqual(['sent 提交', 'refused 班级审核'])
    expect(first!.rows[1]!.says).toEqual(['级别不符', '证书为市级'])
  })

  it('says what was changed, what was asked for and what came back', () => {
    const [latest] = trailOf(twice, listed, 'zh-CN')
    expect(latest!.rows[0]!.says).toEqual(['修改「级别、证书」'])
    expect(latest!.rows[1]!.says).toEqual(['请上传原件', '需要补充：原件、说明'])
    expect(latest!.rows[2]!.pieces).toEqual([
      { kind: 'files', label: '原件', ids: ['x', 'y'] },
      { kind: 'text', label: '说明', text: '见附件' },
    ])
    expect(latest!.rows[3]!.who).toMatchObject({ name: '王老师' })
  })

  it('tells one press once, and what was done outside any round between them', () => {
    const parts = trailOf(
      account({
        revisions: [version('v1', {})],
        rounds: [
          round(1, {
            outcome: 'superseded',
            steps: [step('s1', '班级审核', 'current')],
            events: [
              said('1', 'submitted', AT(1)),
              said('2', 'returned-for-revision', AT(1, 5), {
                route: null,
                stageId: null,
                comment: '请修改',
              }),
            ],
          }),
        ],
        events: [
          {
            kind: 'revision-required',
            actorId: null,
            actorName: null,
            reason: '请修改',
            at: AT(1, 5),
          },
          {
            kind: 'approval-revoked',
            actorId: null,
            actorName: null,
            reason: '材料不实',
            at: AT(3),
          },
        ],
      }),
      listed,
      'zh-CN',
    )
    expect(parts.map((part) => drawn(part.rows))).toEqual([
      ['refused 撤销通过'],
      // stopped where it was sent back: nobody is at a step, and none is ahead
      ['sent 提交', 'asked 退回修改'],
    ])
  })

  it('says what a later determination changed, by the act that made it', () => {
    const determined = (n: number, hours: number, over: object) => ({
      id: `d${String(n)}`,
      source: 'review',
      entryRevisionId: 'v1',
      fields: [
        { id: 'r-hours', schema: { type: 'integer', title: '认定时长' } },
        { id: 'r-level', schema: { type: 'string', title: '认定级别' } },
      ],
      values: { 'r-hours': hours, 'r-level': '校级' },
      createdAt: AT(n),
      actorName: null,
      byPanel: false,
      reviewInstanceId: null,
      reviewEventId: null,
      ...over,
    })
    const parts = trailOf(
      account({
        revisions: [version('v1', {})],
        rounds: [
          round(1, {
            outcome: 'approved',
            steps: [step('s1', '班级审核', 'done')],
            events: [said('1', 'submitted', AT(1)), said('2', 'approved', AT(1, 5))],
          }),
          round(2, {
            outcome: 'approved',
            origin: 'appeal',
            effect: 'corrected',
            revisionId: 'v1',
            steps: [step('s1', '学院复核', 'done')],
            events: [said('3', 'appealed', AT(2)), said('4', 'approved', AT(2, 5))],
          }),
        ],
        events: [
          {
            kind: 'recognition-corrected',
            actorId: null,
            actorName: null,
            reason: '按通知核减',
            at: AT(4),
          },
        ],
        recognitions: [
          determined(1, 4, { reviewEventId: '2' }),
          determined(2, 6, { reviewEventId: '4' }),
          determined(4, 5, { source: 'redetermination' }),
          // of a filing handed in again: it starts over, and changed nothing
          determined(5, 9, { entryRevisionId: 'v2' }),
        ] as unknown as NonNullable<HistoryDto['recognitions']>,
      }),
      listed,
      'zh-CN',
    )
    const says = parts.flatMap((part) => part.rows.map((one) => [one.title, one.says]))
    expect(says).toEqual([
      ['调整认定结果', ['按通知核减', '认定时长由「6」改为「5」']],
      ['提出申诉', []],
      ['学院复核', ['认定时长由「4」改为「6」']],
      ['提交', []],
      ['班级审核', []],
    ])
  })

  it('tells a claim taken back once, though its round and the claim both have it', () => {
    const parts = trailOf(
      account({
        revisions: [version('v1', {})],
        rounds: [
          round(1, {
            outcome: 'cancelled',
            events: [
              said('1', 'submitted', AT(1)),
              said('2', 'cancelled-by-submitter', AT(1, 5), { route: null, stageId: null }),
            ],
          }),
        ],
        events: [
          {
            kind: 'withdrawn-by-submitter',
            actorId: null,
            actorName: null,
            reason: null,
            at: AT(1, 5),
          },
        ],
      }),
      listed,
      'zh-CN',
    )
    expect(parts.map((part) => drawn(part.rows))).toEqual([['sent 提交', 'sent 撤回提交']])
  })

  it('has words of its own for each way a round ends with nobody judging it', () => {
    const ended = (kind: string) => {
      const [part] = trailOf(
        account({
          revisions: [version('v1', {})],
          rounds: [
            round(1, { events: [said('1', 'submitted', AT(1)), said('2', kind, AT(1, 5))] }),
          ],
        }),
        listed,
        'zh-CN',
      )
      return drawn(part!.rows).slice(1)
    }
    const nameless = ended('something-new')
    for (const kind of ['cancelled-item-voided', SUBJECT_EXCLUDED, 'cancelled-by-staff', 'comment'])
      expect(ended(kind), kind).not.toEqual(nameless)
    // who could be found for a step is nobody's news
    expect(ended('assignee-found')).toEqual([])
    expect(ended('assignee-not-found')).toEqual([])
  })

  it('tells a record that was taken back while it was contested once', () => {
    const parts = trailOf(
      account({
        revisions: [version('v1', {})],
        rounds: [
          round(1, {
            origin: 'appeal',
            outcome: 'cancelled',
            events: [
              said('1', 'appealed', AT(1)),
              said('2', 'cancelled-by-staff', AT(1, 5), { comment: '次数有误' }),
            ],
          }),
        ],
        events: [
          {
            kind: 'voided-by-staff',
            actorId: null,
            actorName: '蔡老师',
            reason: '次数有误',
            at: AT(1, 5),
          },
        ],
      }),
      listed,
      'zh-CN',
    )
    expect(parts.map((part) => drawn(part.rows))).toEqual([['sent 提出申诉', 'done 已撤销']])
    expect(parts[0]!.rows[1]!.says).toEqual(['次数有误'])
  })

  it('folds a long round to how it began, where it stands and what is next', () => {
    const row = (mark: TrailRow['mark'], n: number): TrailRow => ({
      key: `${mark}${String(n)}`,
      mark,
      title: `${mark}${String(n)}`,
      at: null,
      says: [],
      who: null,
      pieces: [],
      judged: null,
    })
    const long = [
      row('sent', 0),
      ...[1, 2, 3, 4, 5].map((n) => row('passed', n)),
      row('now', 6),
      ...[7, 8, 9, 10].map((n) => row('ahead', n)),
    ]
    expect(
      foldedOf(long).map((one) =>
        one.kind === 'row' ? one.row.key : `${one.side} ${String(one.count)}`,
      ),
    ).toEqual(['sent0', 'before 4', 'passed5', 'now6', 'ahead7', 'after 3'])
    // four behind and three ahead are read as they are
    const short = [...long.slice(0, 5), ...long.slice(6, 10)]
    expect(foldedOf(short).every((one) => one.kind === 'row')).toBe(true)
    // one that was sent on to another step begins where it stands, and stands there once
    const sentOn = foldedOf(long.slice(6))
    expect(sentOn.map((one) => (one.kind === 'row' ? one.row.key : one.side))).toEqual([
      'now6',
      'ahead7',
      'after',
    ])
  })
})

describe('a form read back', () => {
  const item = {
    currentRevision: {
      scoringConfig: {
        recognitions: {
          'r-level': { label: '认定级别', defaultFromFieldId: 'f2' },
          'r-points': { label: '认定分值' },
        },
      },
    },
  } as never
  const entry = (recognition: object | null) =>
    ({
      source: 'self',
      currentRevision: { id: 'v1', payload: { title: '竞赛', level: 'p', proof: [] }, note: null },
      recognition,
    }) as never
  const standing = (values: object, entryRevisionId = 'v1') => ({
    entryRevisionId,
    fields: [
      {
        id: 'r-level',
        schema: {
          type: 'string',
          enum: ['p', 'c'],
          'x-qualy-enumLabels': { p: '省部级', c: '市级' },
        },
      },
      {
        id: 'r-points',
        schema: { type: 'string', format: 'x-qualy-decimal', title: '认定分值' },
      },
    ],
    values,
  })

  it('has one column until it has been determined, and says what only a reviewer fills in', () => {
    const table = fieldTableOf(entry(null), item, FORM, 'zh-CN')
    expect(table.judged).toBe(false)
    expect(table.lines.map((line) => [line.name, line.says, line.quiet])).toEqual([
      ['名称', '竞赛', false],
      ['级别', '省部级', false],
      ['证书', '未填写', true],
      ['认定分值', '由审核人填写', true],
    ])
  })

  it('stands each determination beside the answer it began as, and marks one that differs', () => {
    const table = fieldTableOf(
      entry(standing({ 'r-level': 'c', 'r-points': '1.50' })),
      item,
      FORM,
      'zh-CN',
    )
    expect(table.judged).toBe(true)
    expect(table.lines.map((line) => [line.name, line.determined, line.adjusted])).toEqual([
      ['名称', null, false],
      ['级别', '市级', true],
      ['证书', null, false],
      ['认定分值', '1.50', false],
    ])
  })

  it('leaves out a determination of an earlier version', () => {
    const table = fieldTableOf(entry(standing({ 'r-level': 'c' }, 'v0')), item, FORM, 'zh-CN')
    expect(table.judged).toBe(false)
    expect(table.lines.every((line) => line.determined === null)).toBe(true)
  })
})
