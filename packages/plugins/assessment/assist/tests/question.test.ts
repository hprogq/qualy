import { Schema as S } from 'effect'
import { describe, expect, it } from 'vitest'
import type { ItemView, ScoreGroupView } from '@qualy/plugin-assessment/plugin'
import type { ScoringFormula } from '@qualy/plugin-assessment-formula/plugin'
import { unsaidAmounts } from '../src/question/amounts.ts'
import { changed, composed, type Grounds, type Problem } from '../src/question/compose.ts'
import { groupRows, groupsFrom } from '../src/question/groups.ts'
import { Groups, Patch, Proposal, Review } from '../src/question/language.ts'
import { inputOf, questionOf, revisionOf, type Question } from '../src/question/question.ts'
import { reviewFrom, usualReview } from '../src/question/review.ts'
import { differencesOf, factsOf, namesOf, saidOf } from '../src/question/tell.ts'

// A question made out of what was said of one, and told again in words: all
// of it without a database, on what core would serve and what it would take.

const PLACE = '01900000-0000-7000-8000-00000000000a'
const OTHER_PLACE = '01900000-0000-7000-8000-00000000000b'
const ROOT = '01900000-0000-7000-8000-000000000001'

const groups: readonly ScoreGroupView[] = [
  {
    id: ROOT,
    parentGroupId: null,
    name: '总评',
    cap: '100.00',
    floor: null,
    sortOrder: 0,
    itemCount: 0,
  },
  {
    id: PLACE,
    parentGroupId: ROOT,
    name: '竞赛',
    cap: '20.00',
    floor: '0.00',
    sortOrder: 0,
    itemCount: 1,
  },
  {
    id: OTHER_PLACE,
    parentGroupId: ROOT,
    name: '服务',
    cap: null,
    floor: null,
    sortOrder: 1,
    itemCount: 0,
  },
]
const lead = { id: '01900000-0000-7000-8000-000000000021', name: '组长' }
const head = { id: '01900000-0000-7000-8000-000000000022', name: '负责人' }
const team = { id: '01900000-0000-7000-8000-000000000031', name: '小组' }
const round = { groups, roles: [lead, head], orgTypes: [team] }
const names = namesOf(round)

const step = (id: string, label: string, role = lead) => ({
  id,
  label,
  selector: { kind: 'roleAt' as const, nodeTypeId: team.id, roleIds: [role.id] },
  quorum: { type: 'any' as const },
})
const route = { normal: [step('one', '初审')], escalation: [step('two', '复核', head)] }

const proposal = (over: Record<string, unknown>): Proposal =>
  S.decodeUnknownSync(Proposal)({
    title: '学科竞赛获奖',
    groupId: PLACE,
    source: { rules: ['省级一等奖 8 分'] },
    filedBy: 'participants',
    entries: 0,
    counted: 0,
    score: { fixed: 2 },
    assumed: [],
    ...over,
  })
const patch = (over: Record<string, unknown>): Patch => S.decodeUnknownSync(Patch)(over)

/** what was made of it, with nothing standing in the way */
const made = (over: Record<string, unknown>, grounds: Grounds = { review: route }) => {
  const { question, problems } = composed(proposal(over), grounds)
  expect(problems).toEqual([])
  return question
}
const altered = (was: Question, over: Record<string, unknown>, grounds: Grounds = {}) => {
  const { question, problems } = changed(was, patch(over), grounds)
  expect(problems).toEqual([])
  return question
}
const whatIsWrong = (was: Question, over: Record<string, unknown>, grounds: Grounds = {}) =>
  changed(was, patch(over), grounds).problems

/** as core keeps it and serves it again: every determination under an id of its own */
const stored = (question: Question, over: Partial<ItemView> = {}): ItemView => {
  const { itemType, title, scoreGroupId, maxEntries, config } = inputOf(question)
  const { recognitions, bindings, ...scoring } = config.scoringConfig as {
    recognitions?: readonly { handle: string; id?: string }[]
    bindings?: Record<string, { kind: string; handle?: string }>
  }
  const idOf = (handle: string) => handle.replace('draft:', 'saved-')
  return {
    id: '01900000-0000-7000-8000-0000000000f1',
    batchId: '01900000-0000-7000-8000-0000000000f0',
    itemType,
    title,
    scoreGroupId,
    maxEntries,
    sortOrder: 0,
    status: 'draft',
    voidReason: null,
    currentRevision: {
      id: '01900000-0000-7000-8000-0000000000f2',
      revisionNo: 1,
      ...config,
      displayConfig: config.displayConfig ?? {},
      scoringConfig: recognitions
        ? {
            ...scoring,
            recognitions: Object.fromEntries(
              recognitions.map(({ handle, id: _id, ...rest }) => [idOf(handle), rest]),
            ),
            bindings: Object.fromEntries(
              Object.entries(bindings!).map(([key, { handle, ...bound }]) => [
                key,
                handle === undefined ? bound : { ...bound, recognitionId: idOf(handle) },
              ]),
            ),
          }
        : scoring,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over,
  } as unknown as ItemView
}
const again = (question: Question) => questionOf(stored(question))

const award = {
  table: {
    conditions: [
      { name: '级别', options: ['国家级', '省级'] },
      { name: '名次', options: ['一等奖', '二等奖'] },
    ],
    amounts: [
      [12, 10],
      [8, 6.5],
    ],
  },
}
const labels = ({ fields }: Question) => fields.map(({ label }) => label)

const hours: ScoringFormula = {
  functionId: '01900000-0000-7000-8000-0000000000c1',
  name: '志愿服务时长',
  description: '时长乘以每小时分值，保留两位小数。',
  versionNo: 3,
  calculator: { ref: 'formula@1', config: { functionId: 'x', versionId: 'y' } },
  parameters: {
    type: 'object',
    properties: {
      hours: {
        type: 'string',
        format: 'qualy-decimal',
        title: '服务时长',
        'x-qualy-maxScale': 1,
        'x-qualy-minimum': '0',
        'x-qualy-maximum': '200',
      },
      kind: {
        type: 'string',
        title: '服务类别',
        enum: ['public', 'event'],
        'x-qualy-enumLabels': { public: '公益服务', event: '赛会服务' },
      },
      rate: {
        type: 'string',
        format: 'qualy-decimal',
        title: '每小时分值',
        'x-qualy-maxScale': 2,
        'x-qualy-minimum': '0',
        'x-qualy-maximum': '9',
      },
    },
    required: ['hours', 'kind', 'rate'],
    additionalProperties: false,
    'x-qualy-order': ['kind', 'hours', 'rate'],
  } as unknown as ScoringFormula['parameters'],
}
const byHours = { formula: { functionId: hours.functionId, settings: { rate: 0.5 } } }
/** the same formula, with these of its inputs not as it has them */
const timed = (inputs?: Record<string, unknown>) => ({
  score: { formula: { functionId: hours.functionId, ...(inputs ? { inputs } : {}) } },
})
/** time on duty instead of service, paid at a rate that somebody settles */
const DUTY = {
  hours: { name: '值班时长', most: 40 },
  rate: { least: 1, most: 3, asked: false },
}

describe('a question made from a proposal', () => {
  it('asks for what an amount depends on, before the proof and after what it was', () => {
    const question = made({
      score: award,
      fields: [
        { label: '赛事名称', type: 'text', required: true },
        { label: '获奖证书', type: 'attachment', required: true, files: 2 },
        { label: '获奖日期', type: 'date', inMaterialPeriod: true },
      ],
    })
    expect(labels(question)).toEqual(['赛事名称', '获奖日期', '级别', '名次', '获奖证书'])
    const [, , level] = question.fields
    expect(level).toMatchObject({
      type: 'choice',
      required: true,
      options: [{ label: '国家级' }, { label: '省级' }],
    })
    // the reviewer determines it, starting from what was filed
    const { scoringConfig } = inputOf(question).config as {
      scoringConfig: {
        calculator: { config: { axes: { key: string }[]; amounts: string[][] } }
        recognitions: { handle: string; defaultFromFieldId: string }[]
        bindings: Record<string, unknown>
      }
    }
    const { axes, amounts } = scoringConfig.calculator.config
    expect(amounts).toEqual([
      ['12', '10'],
      ['8', '6.5'],
    ])
    expect(scoringConfig.recognitions).toEqual(
      question.fields.slice(2, 4).map(({ id, label }, at) => ({
        handle: `draft:${axes[at]!.key}`,
        label,
        refinement: null,
        defaultFromFieldId: id,
      })),
    )
    expect(scoringConfig.bindings).toEqual(
      Object.fromEntries(
        axes.map(({ key }) => [key, { kind: 'recognition', handle: `draft:${key}` }]),
      ),
    )
  })

  it('comes to the very same every time, down to the names of its parts', () => {
    const given = { score: award, fields: [{ label: '赛事名称', type: 'text' }] }
    expect(made(given)).toEqual(made(given))
    const { fields } = made(given)
    expect(new Set(fields.map(({ id }) => id)).size).toBe(fields.length)
    for (const { id, key } of fields) expect([id, key]).toEqual([key, id])
    for (const { id = '' } of fields) expect(id).toMatch(/^f[0-9a-f]{12}$/)
  })

  it('takes the inputs of a formula the same way, and leaves out what is the same for all', () => {
    const question = made({ score: byHours, title: '志愿服务' }, { review: route, formula: hours })
    expect(question.fields).toMatchObject([
      { label: '服务类别', type: 'choice', options: [{ value: 'public' }, { value: 'event' }] },
      { label: '服务时长', type: 'decimal', maxScale: 1, min: '0', max: '200' },
    ])
    expect(question.scoring.sources['rate']).toEqual({ kind: 'constant', value: '0.5' })
  })

  it('takes an input as it is meant here, and asks nobody for what a reviewer settles', () => {
    const question = made(timed(DUTY), { review: route, formula: hours })
    expect(question.fields).toMatchObject([
      { label: '服务类别', type: 'choice' },
      { label: '值班时长', type: 'decimal', min: '0', max: '40' },
    ])
    expect(question.fields).toHaveLength(2)
    expect(question.scoring.sources).toMatchObject({
      hours: {
        label: '值班时长',
        refinement: { 'x-qualy-maxScale': 1, 'x-qualy-minimum': '0', 'x-qualy-maximum': '40' },
        fieldId: question.fields[1]!.id,
      },
      rate: {
        label: '每小时分值',
        refinement: { 'x-qualy-minimum': '1', 'x-qualy-maximum': '3' },
        fieldId: null,
      },
    })
    const graded = {
      table: {
        conditions: [{ name: '成果质量', options: ['优秀', '良好'], asked: false }],
        amounts: [[5], [3]],
      },
    }
    const judged = again(made({ score: graded }))
    expect(judged.fields).toEqual([])
    const facts = factsOf(judged, names, null)
    expect(facts.determined).toMatchObject([{ name: '成果质量', asked: false }])
    expect(
      saidOf({ itemId: 'i', version: 'v', state: 'unpublished' }, judged, facts, null).score,
    ).toEqual(graded)
  })

  it('takes no limit past what the formula takes, and none on what is no number', () => {
    const wrong = (inputs: Record<string, unknown>, settings = {}) =>
      composed(
        proposal({ score: { formula: { functionId: hours.functionId, settings, inputs } } }),
        { review: route, formula: hours },
      ).problems
    const beyond = { problem: 'limits-do-not-fit', input: 'hours', least: '0', most: '200' }
    expect(wrong({ hours: { most: 500 } })).toEqual([beyond])
    expect(wrong({ hours: { least: 5, most: 2 } })).toEqual([beyond])
    expect(wrong({ kind: { most: 2 } })).toEqual([
      { problem: 'limits-do-not-fit', input: 'kind', least: null, most: null },
    ])
    expect(wrong({ speed: { most: 2 } })).toMatchObject([{ problem: 'no-such-input' }])
    expect(wrong({ rate: { most: 2 } }, { rate: 1 })).toEqual([
      { problem: 'fixed-and-determined', inputs: ['rate'] },
    ])
  })

  it('counts the highest, or all of them where that is the same', () => {
    const aggregator = (entries: number, counted: number) =>
      made({ entries, counted }).scoring.aggregator
    expect(aggregator(0, 0).ref).toBe('sum@1')
    expect(aggregator(0, 1).ref).toBe('max@1')
    expect(aggregator(5, 3)).toEqual({ ref: 'top-n-sum@1', config: { n: 3 } })
    expect(aggregator(3, 3).ref).toBe('sum@1')
    expect(aggregator(1, 1).ref).toBe('sum@1')
    expect(made({ entries: 0 }).most).toBeNull()
  })

  it('is given to everybody where nobody files it, with nobody to check it', () => {
    const question = made({
      filedBy: 'nobody',
      score: { fixed: 10 },
      entries: 0,
      counted: 0,
    })
    expect(inputOf(question)).toMatchObject({
      itemType: 'constant',
      maxEntries: 1,
      config: { entryChannels: [], formConfig: {}, reviewPolicy: { mode: 'none' } },
    })
  })

  it('keeps the rule it was made from as its basis, and what is said for those who file', () => {
    const question = made({ description: ' 以证书日期为准。 ' }, { review: route, basis: '第三条' })
    expect(inputOf(question).config.displayConfig).toEqual({
      description: '以证书日期为准。',
      basis: '第三条',
    })
  })

  it('says everything that cannot be made of it at once', () => {
    const wrong = (over: Record<string, unknown>, grounds: Grounds = { review: route }) =>
      composed(proposal(over), grounds).problems.map(({ problem }) => problem)
    const table = (conditions: unknown, amounts: unknown) => ({ table: { conditions, amounts } })
    const level = { name: '级别', options: ['国家级', '省级'] }
    expect(wrong({ score: {} })).toEqual(['one-way-of-scoring'])
    expect(wrong({ score: { fixed: 1, ...award } })).toEqual(['one-way-of-scoring'])
    expect(wrong({ score: { fixed: 0.33333 } })).toEqual(['not-an-amount'])
    expect(wrong({ score: table([level], [[1], [2], [3]]) })).toEqual(['amounts-do-not-fit'])
    expect(wrong({ score: table([], []) })).toEqual(['one-or-two-conditions'])
    expect(
      wrong({
        score: table(
          [
            { name: '级别', options: ['国家级', '国家级'] },
            { name: '级别', options: [] },
          ],
          [[], []],
        ),
        fields: [
          { label: '类别', type: 'choice' },
          { label: '说明', type: 'text' },
          { label: '说明', type: 'date' },
        ],
      }),
    ).toEqual([
      'condition-repeated',
      'option-repeated',
      'options-missing',
      'options-missing',
      'asked-twice',
    ])
    expect(
      wrong({ filedBy: 'nobody', score: award, fields: [{ label: '说明', type: 'text' }] }),
    ).toEqual(['fixed-amount-only', 'nothing-to-file'])
    expect(wrong({ filedBy: 'staff' }, { review: { ...route, escalation: [] } })).toEqual([
      'escalation-needed',
    ])
    expect(
      wrong(
        { score: { formula: { functionId: hours.functionId, settings: { speed: 1 } } } },
        {
          review: route,
          formula: hours,
        },
      ),
    ).toEqual(['no-such-input'])
  })
})

describe('a question changed', () => {
  const was = again(
    made({
      score: award,
      fields: [
        { label: '赛事名称', type: 'text' },
        { label: '获奖证书', type: 'attachment', required: true },
      ],
    }),
  )

  it('is the one it was where nothing is said, to the last word of what is stored', () => {
    expect(changed(was, {}, {}).question).toEqual(was)
    expect(inputOf(was).config.scoringConfig).toEqual(was.scoring.stored)
    // the whole table once more, with every amount as it is, is no change either
    expect(inputOf(altered(was, { score: award }))).toEqual(inputOf(was))
  })

  it('keeps what a condition was, and gives a new option a name of its own', () => {
    const next = altered(was, {
      score: {
        table: {
          conditions: [
            { name: '级别', options: ['国家级', '省级', '市级'] },
            { name: '名次', options: ['二等奖', '一等奖'] },
          ],
          amounts: [
            [10, 12],
            [6.5, 9],
            [3, 4],
          ],
        },
      },
    })
    const [level, place] = [2, 3].map((at) => next.fields[at - 1]!)
    const before = was.fields.find(({ label }) => label === '级别')!
    expect(level).toMatchObject({ id: before.id, label: '级别' })
    expect(level!.options!.slice(0, 2)).toEqual(before.options)
    expect(level!.options![2]).toMatchObject({ label: '市级' })
    expect(place!.options!.map(({ label }) => label)).toEqual(['二等奖', '一等奖'])
    // both determinations are the ones they were
    expect(
      Object.values(next.scoring.sources).map((source) => 'id' in source && source.id),
    ).toEqual(Object.values(was.scoring.sources).map((source) => 'id' in source && source.id))
    const { differences, more } = differencesOf(
      factsOf(was, names, null),
      factsOf(next, names, null),
    )
    expect(more).toBe(0)
    expect(differences).toEqual([
      { of: 'amount', where: ['省级', '一等奖'], was: '8', now: '9' },
      { of: 'amount', where: ['市级', '二等奖'], was: null, now: '3' },
      { of: 'amount', where: ['市级', '一等奖'], was: null, now: '4' },
    ])
  })

  it('takes a condition that goes along with the field it was stated in', () => {
    const next = altered(was, {
      score: { table: { conditions: [award.table.conditions[0]], amounts: [[12], [8]] } },
    })
    expect(labels(next)).toEqual(['赛事名称', '级别', '获奖证书'])
    const fixed = altered(was, { score: { fixed: 5 } })
    expect(labels(fixed)).toEqual(['赛事名称', '获奖证书'])
    // and one that comes takes over the field that asked for it already
    const plain = again(
      made({ fields: [{ label: '级别', type: 'text', hint: '以证书为准' }], score: { fixed: 1 } }),
    )
    const graded = altered(plain, {
      score: { table: { conditions: [award.table.conditions[0]], amounts: [[12], [8]] } },
    })
    expect(graded.fields).toMatchObject([
      { label: '级别', type: 'choice', description: '以证书为准', required: true },
    ])
    expect(graded.fields[0]!.id).not.toBe(plain.fields[0]!.id)
  })

  it('keeps what a reviewer may choose from, over the options there are now', () => {
    const narrow = (enums: readonly string[]): Question => {
      const [key, source] = Object.entries(was.scoring.sources)[0]!
      return {
        ...was,
        scoring: {
          ...was.scoring,
          sources: {
            ...was.scoring.sources,
            [key]: { ...source, refinement: { type: 'string', enum: enums } } as never,
          },
        },
      }
    }
    const [country, province] = was.fields
      .find(({ label }) => label === '级别')!
      .options!.map(({ value }) => value)
    const wider = {
      score: {
        table: {
          conditions: [
            { name: '级别', options: ['国家级', '省级', '市级'] },
            award.table.conditions[1],
          ],
          amounts: [
            [12, 10],
            [8, 6.5],
            [4, 3],
          ],
        },
      },
    }
    const refinement = (from: readonly string[]) => {
      const { sources } = altered(narrow(from), wider).scoring
      const [source] = Object.values(sources)
      return source?.kind === 'recognition' ? source.refinement : undefined
    }
    expect(refinement([province!])).toEqual({ type: 'string', enum: [province] })
    // one that took all of them takes the new one as well
    expect(refinement([country!, province!])).toBeNull()
  })

  it('asks for an input again or no longer, and it stays the determination it was', () => {
    const duty = again(made(timed(DUTY), { review: route, formula: hours }))
    // what is not spoken of stays as it is, down to its limits
    expect(inputOf(altered(duty, timed(), { formula: hours }))).toEqual(inputOf(duty))
    const next = altered(duty, timed({ hours: { asked: false }, rate: { asked: true } }), {
      formula: hours,
    })
    const [kind, rate] = next.fields
    expect(next.fields).toHaveLength(2)
    expect(rate).toMatchObject({ label: '每小时分值', min: '1', max: '3' })
    expect(next.scoring.sources).toEqual({
      kind: { ...duty.scoring.sources['kind'], fieldId: kind!.id },
      hours: { ...duty.scoring.sources['hours'], fieldId: null },
      rate: { ...duty.scoring.sources['rate'], fieldId: rate!.id },
    })
    const { differences } = differencesOf(factsOf(duty, names, hours), factsOf(next, names, hours))
    expect(differences).toMatchObject([
      {
        of: 'determined',
        was: { asked: true },
        now: { name: '值班时长', most: '40', asked: false },
      },
      { of: 'determined', was: { asked: false }, now: { name: '每小时分值', asked: true } },
      { of: 'field', was: null, now: { label: '每小时分值' } },
      { of: 'field', was: { label: '值班时长' }, now: null },
    ])
  })

  it('changes a field without losing what it is known by, or what nobody here has a word for', () => {
    const [name] = was.fields
    const kept = {
      ...was,
      fields: was.fields.map((field) => (field === name ? { ...field, maxLength: 80 } : field)),
    }
    const next = altered(kept, {
      changeFields: [{ id: name!.id, label: '赛事全称', required: true, hint: '与证书一致' }],
      addFields: [{ label: '获奖日期', type: 'date' }],
      removeFields: [was.fields.at(-1)!.id],
    })
    expect(next.fields).toMatchObject([
      { id: name!.id, label: '赛事全称', required: true, description: '与证书一致', maxLength: 80 },
      { label: '获奖日期' },
      { label: '级别' },
      { label: '名次' },
    ])
    expect(labels(next)).toHaveLength(4)
  })

  it('leaves the fields of the score to the score', () => {
    const level = was.fields.find(({ label }) => label === '级别')!
    const wrong = whatIsWrong(was, {
      removeFields: [level.id, 'nothing'],
      changeFields: [
        { id: level.id, options: ['甲'] },
        { id: was.fields[0]!.id, options: ['甲'] },
      ],
    })
    expect(wrong).toEqual<readonly Problem[]>([
      { problem: 'field-of-the-score', field: '级别' },
      { problem: 'no-such-field', id: 'nothing' },
      { problem: 'field-of-the-score', field: '级别' },
      { problem: 'not-a-choice', field: '赛事名称' },
    ])
    // how to fill it in is nobody's but the form's
    const [, asked] = altered(was, {
      addFields: [{ label: '级别', type: 'text', hint: '以主办单位为准' }],
    }).fields
    expect(asked).toMatchObject({ id: level.id, type: 'choice', description: '以主办单位为准' })
  })

  it('keeps the steps it has when it is reviewed another way', () => {
    const next = altered(
      was,
      {},
      { review: { ...route, normal: [step('', '初审'), step('', '终审', head)] } },
    )
    const { normal, escalation } = next.review as typeof route
    expect(normal[0]!.id).toBe((was.review as typeof route).normal[0]!.id)
    expect(normal[1]!.id).toMatch(/^s[0-9a-f]{12}$/)
    expect(escalation).toEqual((was.review as typeof route).escalation)
  })

  it('reads to its editor like a version, with the new determinations told apart', () => {
    const next = altered(was, {
      score: {
        table: {
          conditions: [award.table.conditions[0], { name: '角色', options: ['主力', '替补'] }],
          amounts: [
            [12, 6],
            [8, 4],
          ],
        },
      },
    })
    const { recognitions, bindings } = revisionOf(next).scoringConfig as {
      recognitions: Record<string, { label: string }>
      bindings: Record<string, { recognitionId: string }>
    }
    const [kept, fresh] = Object.keys(recognitions)
    expect(kept).toMatch(/^saved-/)
    expect(fresh).toMatch(/^new-c[0-9a-f]{12}$/)
    expect(Object.values(bindings).map(({ recognitionId }) => recognitionId)).toEqual([kept, fresh])
  })
})

describe('a question told', () => {
  it('says the same to a model as the proposal it came from', () => {
    const given = {
      score: award,
      entries: 5,
      counted: 2,
      fields: [
        { label: '赛事名称', type: 'text', required: true, hint: '全称' },
        { label: '获奖证书', type: 'attachment', files: 2 },
      ],
    }
    const question = again(made(given, { review: route, basis: '第三条' }))
    const facts = factsOf(question, names, null)
    const said = saidOf({ itemId: 'i', version: 'v', state: 'unpublished' }, question, facts, null)
    expect(said).toMatchObject({
      title: '学科竞赛获奖',
      groupId: PLACE,
      filedBy: 'participants',
      entries: 5,
      counted: 2,
      basis: '第三条',
      score: award,
      review: {
        steps: [{ name: '初审', role: ['组长'], at: '小组' }],
        escalation: [{ name: '复核', role: ['负责人'], at: '小组' }],
      },
    })
    expect(said.fields.map(({ label, ofScore }) => [label, ofScore])).toEqual([
      ['赛事名称', undefined],
      ['级别', true],
      ['名次', true],
      ['获奖证书', undefined],
    ])
    // the options of a condition stand in the table, and are said there
    expect(said.fields[1]).not.toHaveProperty('options')
    expect(facts.group).toEqual(['竞赛'])
  })

  it('says a formula by its name, and what is fixed in the words of its options', () => {
    const settings = { rate: 0.5, kind: '公益服务' }
    const question = again(
      made(
        { score: { formula: { functionId: hours.functionId, settings } } },
        { review: route, formula: hours },
      ),
    )
    expect(question.scoring.sources['kind']).toEqual({ kind: 'constant', value: 'public' })
    const facts = factsOf(question, names, hours)
    expect(facts.score).toEqual({
      by: 'formula',
      name: '志愿服务时长',
      version: 3,
      settings: [
        { name: '服务类别', value: '公益服务' },
        { name: '每小时分值', value: '0.5' },
      ],
    })
    // one it may not look at is only known to be scored some other way
    expect(factsOf(question, names, null)).toMatchObject({ score: { by: 'other' }, determined: [] })
  })

  it('says what is not as the formula has it, the way it was said', () => {
    const question = again(made(timed(DUTY), { review: route, formula: hours }))
    const facts = factsOf(question, names, hours)
    expect(facts.determined).toEqual([
      { id: 'kind', name: '服务类别', least: null, most: null, asked: true },
      { id: 'hours', name: '值班时长', least: null, most: '40', asked: true },
      { id: 'rate', name: '每小时分值', least: '1', most: '3', asked: false },
    ])
    const { functionId, name, description: about, versionNo: version } = hours
    expect(
      saidOf({ itemId: 'i', version: 'v', state: 'unpublished' }, question, facts, hours).score,
    ).toEqual({ formula: { functionId, name, version, about, inputs: DUTY } })
  })

  it('says what a formula does, and what the settings of it are called', () => {
    const question = again(made({ score: byHours }, { review: route, formula: hours }))
    const facts = factsOf(question, names, hours)
    const said = saidOf({ itemId: 'i', version: 'v', state: 'unpublished' }, question, facts, hours)
    // set by the names of the source, and spoken of by those people see
    expect(said.score.formula).toMatchObject({
      about: '时长乘以每小时分值，保留两位小数。',
      settings: { rate: '0.5' },
      called: { rate: '每小时分值' },
    })
    const silent = { ...hours, description: null }
    expect(
      saidOf({ itemId: 'i', version: 'v', state: 'unpublished' }, question, facts, silent).score
        .formula,
    ).not.toHaveProperty('about')
  })

  it('counts the cells past a dozen instead of saying every one', () => {
    const options = Array.from({ length: 20 }, (_, at) => `第 ${at + 1} 名`)
    const scored = (more: number) => ({
      score: {
        table: {
          conditions: [{ name: '名次', options }],
          amounts: options.map((_, at) => [20 - at + more]),
        },
      },
    })
    const was = made(scored(0))
    const { differences, more } = differencesOf(
      factsOf(was, names, null),
      factsOf(altered(was, scored(1)), names, null),
    )
    expect([differences.length, more]).toEqual([12, 8])
  })
})

describe('who reviews a question', () => {
  const item = (title: string, policy: unknown, over: Partial<ItemView> = {}): ItemView => {
    const one = stored(made({ title }))
    return {
      ...one,
      id: `01900000-0000-7000-8000-0000000001${title}`,
      currentRevision: { ...one.currentRevision!, reviewPolicy: policy },
      ...over,
    }
  }
  const policyOf = (normal: unknown, escalation: unknown = []) => ({
    normal: { stages: normal },
    escalation: { stages: escalation },
  })
  const here = {
    ...round,
    items: [
      item('01', policyOf([step('a', '初审')])),
      item('02', policyOf([step('b', '初审')])),
      item('03', policyOf([step('c', '登记')], [step('d', '复核', head)]), {
        scoreGroupId: OTHER_PLACE,
      }),
    ],
  }
  const read = (given: Record<string, unknown>, from?: typeof route) => {
    const problems: Problem[] = []
    const policy = reviewFrom(S.decodeUnknownSync(Review)(given), here, from, (problem, detail) =>
      problems.push({ problem, ...detail }),
    )
    return { policy, problems }
  }

  it('is whoever reviews most of the group, and for what staff record, whoever decides a dispute', () => {
    expect(usualReview(here, PLACE, false)!.normal[0]!.label).toBe('初审')
    expect(usualReview(here, OTHER_PLACE, false)!.normal[0]!.label).toBe('登记')
    expect(usualReview(here, PLACE, true)!.escalation[0]!.label).toBe('复核')
    expect(usualReview({ ...here, items: here.items.slice(0, 2) }, PLACE, true)).toBeUndefined()
  })

  it('is said by the names of roles and units, or by a question that has it already', () => {
    const { policy, problems } = read({
      steps: [
        { name: '初审', role: '组长', at: '小组' },
        { name: '终审', role: '负责人' },
      ],
    })
    expect(problems).toEqual([])
    expect(policy).toMatchObject({
      normal: [
        { label: '初审', selector: { kind: 'roleAt', nodeTypeId: team.id, roleIds: [lead.id] } },
        { label: '终审', selector: { kind: 'nearestRole', roleId: head.id } },
      ],
      escalation: [],
    })
    expect(read({ like: here.items[2]!.id }).policy).toMatchObject({ normal: [{ label: '登记' }] })
    expect(read({ none: true }).policy).toBe('none')
    // the other route stays the one there is
    expect(read({ escalation: [{ name: '再审', role: '负责人' }] }, route).policy).toMatchObject({
      normal: route.normal,
      escalation: [{ label: '再审' }],
    })
  })

  it('names what there is where somebody is asked who does not exist', () => {
    expect(read({ steps: [{ name: '初审', role: '主任', at: '部门' }] }).problems).toEqual([
      { problem: 'no-such-role', role: '主任', roles: ['组长', '负责人'] },
      { problem: 'no-such-unit', at: '部门', units: ['小组'] },
    ])
    expect(read({ like: PLACE }).problems).toMatchObject([{ problem: 'no-such-review' }])
    expect(read({}).problems).toEqual([{ problem: 'one-way-of-review' }])
  })
})

describe('new groups', () => {
  const read = (given: readonly unknown[], there: readonly ScoreGroupView[]) => {
    const problems: Problem[] = []
    const wanted = groupsFrom(S.decodeUnknownSync(Groups)(given), there, (problem, detail) =>
      problems.push({ problem, ...detail }),
    )
    return { wanted, problems }
  }

  it('go into the outermost one, into one that is named, or make the first tree', () => {
    const { wanted, problems } = read(
      [
        { name: '实践', cap: 10 },
        { name: '调研', cap: 4.5, floor: 0, into: '实践' },
        { name: '省级以上', into: PLACE },
        { name: '社区', into: '服务' },
      ],
      groups,
    )
    expect(problems).toEqual([])
    expect(wanted).toEqual([
      { name: '实践', cap: '10', floor: null, into: { id: ROOT } },
      { name: '调研', cap: '4.5', floor: '0', into: { at: 0 } },
      { name: '省级以上', cap: null, floor: null, into: { id: PLACE } },
      { name: '社区', cap: null, floor: null, into: { id: OTHER_PLACE } },
    ])
    expect(groupRows(wanted, groups).map(({ name, depth, there }) => [name, depth, there])).toEqual(
      [
        ['总评', 0, true],
        ['竞赛', 1, true],
        ['省级以上', 2, false],
        ['服务', 1, true],
        ['社区', 2, false],
        ['实践', 1, false],
        ['调研', 2, false],
      ],
    )
    expect(read([{ name: '总分', cap: 100 }, { name: '实践' }], []).wanted).toEqual([
      { name: '总分', cap: '100', floor: null, into: null },
      { name: '实践', cap: null, floor: null, into: { at: 0 } },
    ])
  })

  it('are refused where they are there already, or go nowhere', () => {
    const { problems } = read(
      [
        { name: '竞赛' },
        { name: '实践', cap: 1, floor: 2 },
        { name: '实践' },
        { name: '调研', into: '不存在' },
      ],
      groups,
    )
    expect(problems).toEqual([
      { problem: 'already-there', group: '竞赛', id: PLACE },
      { problem: 'floor-above-cap', group: '实践' },
      { problem: 'already-there', group: '实践' },
      { problem: 'no-such-group', into: '不存在' },
    ])
  })
})

describe('an amount nobody said', () => {
  const unsaid = (amounts: readonly string[], ...passages: readonly string[]) =>
    unsaidAmounts(amounts, passages)

  it('is one that stands in none of the words, however they write it', () => {
    expect(unsaid(['8', '6.5', '7'], '一等奖 8 分，二等奖６．５分')).toEqual(['7'])
    expect(
      unsaid(['3', '12', '0.5', '2.5', '25'], '加三分；十二分；半分；两分半；二十五分'),
    ).toEqual([])
    expect(unsaid(['1.5', '-2', '0'], '一点五分，每次扣 2 分')).toEqual([])
    expect(unsaid(['4.50'], '| 省级 | 4.5 |')).toEqual([])
  })

  it('is not taken for said where the number counts something else', () => {
    expect(unsaid(['3', '5', '50'], '前 3 名，每年不超过 5 次，按 50% 计')).toEqual([
      '3',
      '5',
      '50',
    ])
    expect(unsaid(['20'], '第二十条')).toEqual(['20'])
  })
})
