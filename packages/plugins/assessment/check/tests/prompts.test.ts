import { describe, expect, it } from 'vitest'
import {
  askedOf,
  type ClaimAtHand,
  isCode,
  type PromptWords,
  said,
} from '@qualy/plugin-assessment/plugin'
import {
  answersQuestion,
  conditionsQuestion,
  rulesOf,
  valuesQuestion,
} from '../src/server/claim-words.ts'
import { wordsToLookUp } from '../src/server/looked-up.ts'
import { PROMPTS } from '../src/server/prompts.ts'

// What a model is told, and what it is not. This is used by institutions of
// every kind: what they call things comes from them, what an item is about
// from its rules, and nothing here may take them for one kind.

const WORDS: PromptWords = {
  participant: '甲方',
  entry: '乙单',
  item: '丙目',
  reviewer: '丁员',
  identifier: '戊号',
}

const claim: ClaimAtHand = {
  tenantId: 't',
  batchId: 'b',
  batchName: '年度评定',
  entryId: 'e',
  instanceId: 'i',
  itemId: 'm',
  revisionId: 'r',
  questionRevisionId: 'q',
  open: true,
  roundNo: 2,
  contested: false,
  range: { start: '2025-01-01', end: '2026-01-01' },
  question: {
    title: '参加培训',
    groups: ['发展', '培训'],
    guidance: null,
    rule: '按学时认定。',
    fields: [
      { id: 'a', key: 'name', schema: { type: 'string', title: '名称' }, value: 'HT-2025-01' },
      { id: 'b', key: 'hours', schema: { type: 'integer', minimum: 0, maximum: 99 }, value: 8 },
      { id: 'c', key: 'done', schema: { type: 'boolean', title: '完成' }, value: true },
    ],
    determinations: [
      { id: 'd1', from: 'hours', schema: { type: 'integer', minimum: 0, maximum: 9 } },
      {
        id: 'd2',
        from: null,
        schema: { type: 'string', enum: ['x', 'y'], title: '级别', description: '以证书为准' },
      },
    ],
  },
  subject: {
    participantId: 'p',
    userId: 'u',
    name: '罗禾',
    businessNo: 'H02317',
    units: [
      { name: '示例公司', kind: '公司' },
      { name: '装配二班', kind: '班组' },
    ],
    movedTo: [{ name: '仓储部', kind: '部门' }],
    kind: '员工',
  },
  note: '证书在第二页',
  files: [{ attachmentId: 'f', field: 'files', answers: null }],
  said: [
    { id: 's1', kind: 'refused', reason: '材料不全', words: '缺少学时', pieces: [] },
    {
      id: 's2',
      kind: 'asked',
      reason: null,
      words: '请补充',
      pieces: [{ label: '说明', answer: '在背面' }],
    },
  ],
}
const basis = [
  {
    id: 'p1',
    kind: 'condition' as const,
    scope: 'round' as const,
    name: null,
    source: null,
    text: '须盖章',
    version: '1',
  },
  {
    id: 'p2',
    kind: 'method' as const,
    scope: 'question' as const,
    name: null,
    source: null,
    text: '半天按 4 学时',
    version: '1',
  },
  {
    id: 'c1',
    kind: 'clause' as const,
    scope: 'question' as const,
    name: '第三条',
    source: '培训办法',
    text: '培训须经批准。',
    version: '1',
  },
]
const sheet = {
  attachmentId: 'f',
  file: 1,
  page: 1,
  pages: 1,
  clear: 'all' as const,
  lines: [{ text: '罗禾 8 学时', place: null }],
  marks: [],
  picture: null,
}
const given = {
  claim,
  asked: askedOf(claim.question),
  rules: rulesOf(claim.question.rule, basis),
  sheets: [sheet],
  words: WORDS,
}
const prompt = (id: string) => PROMPTS.find((one) => one.id.startsWith(`${id}@`))!.text
const questions = {
  values: valuesQuestion({ ...given, prompt: prompt('values') }),
  conditions: conditionsQuestion({ ...given, prompt: prompt('conditions') }),
  answers: answersQuestion({ ...given, prompt: prompt('answers') }),
}

describe('a question to a model', () => {
  it('calls everything what the institution calls it', () => {
    for (const { text } of PROMPTS) said(text, WORDS)
    expect(() => said('{nobody}', WORDS)).toThrow('asks for {nobody}')
    for (const question of Object.values(questions)) {
      expect(question).toContain('甲方')
      expect(question).not.toMatch(/\{[a-z]+\}/)
      for (const own of ['参评人', '审核人', '申报', '学工号']) expect(question).not.toContain(own)
    }
  })

  it('tells what is known of a claim, each thing where it belongs', () => {
    for (const told of [
      '发展 / 培训 / 参加培训，材料的时间范围为 2025-01-01 至 2025-12-31',
      '- f1 名称（编号）',
      '- f3 完成（是或否）',
      '- d1 级别（选项：x、y，以证书为准）',
      'B1 按学时认定。',
      'T1 须盖章',
      'R1 半天按 4 学时',
      'C1 《培训办法》第三条 培训须经批准。',
      '戊号：H02317',
      '所在单位（由外到内）：示例公司（公司） > 装配二班（班组）',
      '现在所在单位：仓储部（部门）',
      '- f3 完成：是',
      '备注：证书在第二页',
      '补充说明（说明）：在背面',
      '姓名或戊号出现在这些行：1-1',
      '1-1 罗禾 8 学时',
    ]) {
      expect(questions.values).toContain(told)
    }
    // what is only a way to count is held against nobody
    expect(questions.conditions).toMatch(/## 要求\nT1 须盖章\n\n## 认定方法\nB1 按学时认定。\nR1/)
  })

  it('has the rows of a list apart from the rules, and says what they are', () => {
    const rules = rulesOf(claim.question.rule, [
      ...basis,
      { ...basis[2]!, id: 'l', kind: 'list', source: '培训目录', name: null, text: '' },
      { ...basis[2]!, id: 'e', kind: 'entry', source: '培训目录', name: null, text: '名称: 急救' },
    ])
    expect(rules.map(({ name }) => name)).toEqual(['B1', 'T1', 'R1', 'C1', 'L1'])
    for (const ask of [
      valuesQuestion({ ...given, rules, prompt: '' }),
      conditionsQuestion({ ...given, rules, prompt: '' }),
    ]) {
      const [, before, after] = /([\s\S]*)## 名称相近的条目\n([\s\S]*)/.exec(ask)!
      expect(after).toMatch(
        /^以下条目按乙单和材料中的文字.*\nL1 《培训目录》 名称: 急救\n\n## 甲方/,
      )
      expect(before).not.toContain('培训目录')
    }
    // nothing is said of rows where there are none
    expect(questions.values).not.toContain('名称相近的条目')
  })

  it('looks a claim up by the names filed and by what the material says', () => {
    const { question } = claim
    const text = (key: string, value: unknown) => ({
      id: key,
      key,
      schema: { type: 'string' as const, title: key },
      value,
    })
    const lines = Array.from({ length: 200 }, (_, n) => ({
      text: `第 ${String(n)} 行 ${'字'.repeat(20)}`,
      place: null,
    }))
    const words = wordsToLookUp(
      {
        question: {
          ...question,
          fields: [
            ...question.fields,
            text('name', '急救员培训'),
            text('empty', ' '),
            text('story', '长'.repeat(400)),
            { ...text('level', 'x'), schema: { type: 'string', enum: ['x', 'y'] } },
          ],
        },
      },
      [{ ...sheet, lines }],
    )
    // neither what was chosen nor what was counted, nor a whole story
    expect(words.slice(0, 2)).toEqual(['HT-2025-01', '急救员培训'])
    expect(words).toHaveLength(7)
    expect(words[2]).toMatch(/^第 0 行/)
    expect(words.every((one) => one.length <= 500)).toBe(true)
  })

  it('has earlier words as questions, and nowhere else', () => {
    expect(questions.answers).toContain('O1 上一轮没有通过的原因：材料不全。缺少学时')
    expect(questions.answers).toContain('O2 要求补充的内容：请补充\n  - 说明')
    expect(questions.values).not.toContain('缺少学时')
    expect(questions.conditions).not.toContain('缺少学时')
  })

  it('takes letters and figures for a number of something, and words for words', () => {
    for (const code of ['HT-2025-0107', '10.5555/jscs.2025.00214', 'H02317']) {
      expect(isCode(code)).toBe(true)
    }
    for (const words of ['叉车操作培训', 'Autumn term 2025', '2025', 'Safety', '']) {
      expect(isCode(words)).toBe(words === '2025')
    }
  })
})
