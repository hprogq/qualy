import { describe, expect, it } from 'vitest'
import { Schema } from 'effect'
import { OpenAiStructuredOutput } from 'effect/ai'
import type { EvaluatedCase } from '@qualy/plugin-assessment-formula/plugin'
import { SYSTEM_PROMPT } from '../src/formula-candidate.ts'
import {
  candidateCases,
  cleanQuestions,
  contractChanges,
  completeSource,
  ModelEdit,
  editPrompt,
  examplesMoved,
  judgeEdit,
  proposalExamples,
  repairProblems,
  sourceMoved,
  undecidedExamples,
  type EditTask,
  type WorkCase,
} from '../src/formula-edit.ts'

// A formula changed for its author: which cases stand on the author's word
// and which on the model's, what changed in the contract as the compiler
// read it, and when a repair is asked for and when the author decides.

const KINDS = { level: 'choice', rank: 'integer', scoreUnit: 'decimal' } as const

const author = (name: string, rank: number, expected: string): WorkCase => ({
  name,
  input: { level: 'city', rank, scoreUnit: '0.1' },
  expected,
  origin: 'author',
})

const ran = (actual: string, expected?: string): EvaluatedCase => ({
  actual,
  ...(expected === undefined ? {} : { expected, passed: actual === expected }),
})

const noChanges = { caseChanges: [], newCases: [] }

describe('the cases a candidate comes with', () => {
  it("keeps the author's cases on the author's word, and marks what the model touched", () => {
    const formula = [
      author('市级第一名', 1, '1'),
      author('市级第三名', 3, '0.6'),
      author('旧', 2, '0.8'),
    ]
    const { cases, removed } = candidateCases(
      formula,
      {
        caseChanges: [
          { case: 1, kind: 'adjust', input: [], expected: '0.8', reason: '每名递减 0.1' },
          { case: 1, kind: 'remove', input: [], expected: null, reason: '第二次说的不算' },
          { case: 2, kind: 'remove', input: [], expected: null, reason: '重复' },
        ],
        newCases: [
          {
            name: '市级第六名',
            values: [
              { parameter: 'level', value: 'city' },
              { parameter: 'rank', value: '6' },
              { parameter: 'scoreUnit', value: '0.1' },
            ],
            expected: '0.5',
            reason: '边界',
          },
        ],
      },
      KINDS,
    )
    expect(cases.map((one) => [one.name, one.expected, one.origin, one.change])).toEqual([
      ['市级第一名', '1', 'author', 'keep'],
      ['市级第三名', '0.8', 'model', 'adjust'],
      ['市级第六名', '0.5', 'model', 'new'],
    ])
    expect(cases[2]!.input).toEqual({ level: 'city', rank: 6, scoreUnit: '0.1' })
    expect(removed).toEqual([{ from: 2, name: '旧', reason: '重复' }])
  })

  it('migrates only the fields named, and drops a parameter the contract lost', () => {
    const { cases } = candidateCases(
      [
        {
          name: 'a',
          input: { code: 'CP-2026-A1', unit: '0.1', old: true },
          expected: '3.25',
          origin: 'author',
        },
      ],
      {
        caseChanges: [
          {
            case: 0,
            kind: 'migrate',
            input: [{ parameter: 'code', value: 'COM-123456' }],
            expected: null,
            reason: '编号格式变了',
          },
        ],
        newCases: [],
      },
      { code: 'text', unit: 'decimal' },
    )
    // the expectation is kept, and the case is the model's proposal all the same:
    // under another input it is no longer what the author wrote
    expect(cases[0]).toMatchObject({
      input: { code: 'COM-123456', unit: '0.1' },
      expected: '3.25',
      origin: 'model',
      change: 'migrate',
    })
  })

  it('says why a value cannot be read for its parameter', () => {
    const { cases } = candidateCases(
      [],
      {
        caseChanges: [],
        newCases: [
          { name: 'x', values: [{ parameter: 'rank', value: 'third' }], expected: '1', reason: '' },
        ],
      },
      KINDS,
    )
    expect(cases[0]!.problem).toBe('third is not an integer')
  })
})

describe("a candidate's cases against the examples the editor held", () => {
  // the editor's three examples, as the exchange began with them
  const base = [
    { name: '市级第一名', input: { level: 'city', rank: 1, scoreUnit: '0.1' }, expected: '1' },
    { name: '市级第三名', input: { level: 'city', rank: 3, scoreUnit: '0.1' }, expected: '0.6' },
    { name: '旧', input: { level: 'city', rank: 2, scoreUnit: '0.1' }, expected: '0.8' },
  ]
  const first = base.map((one, root): WorkCase => ({ ...one, origin: 'author', root }))
  const firstAnswer = {
    caseChanges: [
      { case: 1, kind: 'adjust' as const, input: [], expected: '0.8', reason: '每名递减 0.1' },
      { case: 2, kind: 'remove' as const, input: [], expected: null, reason: '重复' },
    ],
    newCases: [
      {
        name: '市级第六名',
        values: [
          { parameter: 'level', value: 'city' },
          { parameter: 'rank', value: '6' },
          { parameter: 'scoreUnit', value: '0.1' },
        ],
        expected: '0.5',
        reason: '边界',
      },
    ],
  }
  const sixth = { level: 'city', rank: 6, scoreUnit: '0.1' }

  it('says what a first candidate would change, drop and add, all of it waiting', () => {
    const candidate = candidateCases(first, firstAnswer, KINDS)
    expect(proposalExamples(base, first, candidate)).toEqual([
      { kind: 'change', index: 1, expected: '0.8', reason: '每名递减 0.1' },
      { kind: 'add', name: '市级第六名', input: sixth, expected: '0.5', reason: '边界' },
      { kind: 'remove', index: 2, reason: '重复' },
    ])
    // with nothing said about it, the next run goes on with every proposal still the model's
    expect(undecidedExamples(first, candidate)).toEqual([
      { ...base[0], index: 0, settled: true },
      { ...base[1], expected: '0.8', index: 1, settled: false },
      { name: '市级第六名', input: sixth, expected: '0.5', index: null, settled: false },
      { ...base[2], index: 2, settled: true },
    ])
  })

  it('keeps what the author settled settled, and never lets a waiting proposal become theirs', () => {
    // the author kept the third place as it was, agreed to the removal, and said nothing of the sixth
    const second: WorkCase[] = [
      { ...first[0]! },
      { ...first[1]!, declined: true },
      { name: '市级第六名', input: sixth, expected: '0.5', origin: 'model', root: null },
    ]
    // the model leaves every case alone this time
    const candidate = candidateCases(second, noChanges, KINDS)
    expect(proposalExamples(base, second, candidate)).toEqual([
      // still waiting: one more question does not make it the author's
      { kind: 'add', name: '市级第六名', input: sixth, expected: '0.5', reason: null },
      // gone with the author's agreement, and still theirs to take back
      { kind: 'remove', index: 2, reason: null, settled: true },
    ])
  })

  it('keeps a name the author gave an existing example even if nothing else changed', () => {
    const renamed = first.map((one, index) =>
      index === 1 ? { ...one, name: '前三名的末位' } : one,
    )
    const was = { ...base[1]!, name: '前三名的末位' }
    expect(proposalExamples(base, renamed, candidateCases(renamed, noChanges, KINDS))).toEqual([
      {
        kind: 'change',
        index: 1,
        input: was.input,
        expected: was.expected,
        reason: null,
        was,
        settled: true,
      },
    ])
    expect(
      proposalExamples(base, renamed, candidateCases(renamed, firstAnswer, KINDS))?.[0],
    ).toMatchObject({
      kind: 'change',
      index: 1,
      expected: '0.8',
      was,
    })
  })

  it('marks a change the author took as taken, until the model touches it again', () => {
    const taken: WorkCase[] = [
      { ...first[0]! },
      { ...first[1]!, expected: '0.8' },
      { ...first[2]! },
    ]
    const third = base[1]!.input
    // the author's word, as they settled it: rejecting anything said of it later keeps it
    const was = { input: third, expected: '0.8' }
    expect(proposalExamples(base, taken, candidateCases(taken, noChanges, KINDS))).toEqual([
      { kind: 'change', index: 1, input: third, expected: '0.8', reason: null, was, settled: true },
    ])
    const again = candidateCases(
      taken,
      {
        caseChanges: [{ case: 1, kind: 'adjust', input: [], expected: '0.7', reason: '重新核算' }],
        newCases: [],
      },
      KINDS,
    )
    expect(proposalExamples(base, taken, again)).toEqual([
      { kind: 'change', index: 1, input: third, expected: '0.7', reason: '重新核算', was },
    ])
  })

  it('says a candidate that puts an example back as the editor has it over the author’s word', () => {
    // the author took 0.8 for the third place; the next candidate makes it 0.6 again
    const taken: WorkCase[] = [
      { ...first[0]! },
      { ...first[1]!, expected: '0.8' },
      { ...first[2]! },
    ]
    const back = candidateCases(
      taken,
      {
        caseChanges: [
          { case: 1, kind: 'adjust', input: [], expected: '0.6', reason: '恢复原规则' },
        ],
        newCases: [],
      },
      KINDS,
    )
    expect(proposalExamples(base, taken, back)).toEqual([
      {
        kind: 'change',
        index: 1,
        input: base[1]!.input,
        expected: '0.6',
        reason: '恢复原规则',
        was: { input: base[1]!.input, expected: '0.8' },
      },
    ])
  })

  it('keeps a case the author took from the model when a later candidate would drop it', () => {
    const second: WorkCase[] = [
      ...first,
      { name: '市级第六名', input: sixth, expected: '0.5', origin: 'author', root: null },
    ]
    const candidate = candidateCases(
      second,
      {
        caseChanges: [{ case: 3, kind: 'remove', input: [], expected: null, reason: '不再需要' }],
        newCases: [],
      },
      KINDS,
    )
    expect(proposalExamples(base, second, candidate)).toEqual([
      {
        kind: 'add',
        name: '市级第六名',
        input: sixth,
        expected: '0.5',
        reason: null,
        settled: true,
      },
    ])
  })

  it('carries an earlier addition through an unanswered score change and a proposed removal', () => {
    const was = { name: '市级第六名', input: sixth, expected: '0.5' }
    const pending: WorkCase[] = [
      { ...was, expected: '0.4', root: null, origin: 'model', authorVersion: was },
    ]
    const kept = candidateCases(pending, noChanges, KINDS)
    expect(undecidedExamples(pending, kept)).toMatchObject([
      { index: null, addedFrom: 0, settled: false },
    ])
    expect(undecidedExamples(pending, null)).toMatchObject([
      { index: null, addedFrom: 0, settled: false },
    ])
    const gone = candidateCases(
      pending,
      {
        caseChanges: [{ case: 0, kind: 'remove', input: [], expected: null, reason: '移除' }],
        newCases: [],
      },
      KINDS,
    )
    expect(proposalExamples([], pending, gone)).toEqual([
      { ...was, kind: 'add', reason: null, settled: true },
    ])
    expect(undecidedExamples(pending, gone)).toEqual([{ ...was, index: null, settled: true }])
  })

  it('has nothing to say for a request kept before a case said which example it was', () => {
    const old = base.map((one): WorkCase => ({ ...one, origin: 'author' }))
    const candidate = candidateCases(old, noChanges, KINDS)
    expect(proposalExamples(base, old, candidate)).toBeNull()
    expect(undecidedExamples(old, candidate)).toBeNull()
    expect(undecidedExamples(old, null)).toBeNull()
  })

  it('goes on from what a run was itself given when nothing came of it', () => {
    expect(undecidedExamples([{ ...first[1]!, declined: true }], null)).toEqual([
      { ...base[1], index: 1, settled: true, declined: true },
    ])
  })
})

describe('what changed in the contract', () => {
  it('reads every change off the two compiled contracts', () => {
    const input = (properties: object, order: string[]) => ({
      type: 'object',
      properties,
      'x-qualy-order': order,
    })
    const before = {
      input: input(
        {
          category: { type: 'string', enum: ['a', 'b'], title: '成果类别' },
          code: {
            type: 'string',
            minLength: 8,
            maxLength: 24,
            pattern: '^[A-Z]{2}$',
            title: '认定编号',
          },
          gone: { type: 'boolean' },
        },
        ['category', 'code', 'gone'],
      ),
      output: { type: 'string', 'x-qualy-maxScale': 2 },
    }
    const after = {
      input: input(
        {
          category: { type: 'string', enum: ['a', 'b', 'practice'], title: '成果类别' },
          code: {
            type: 'string',
            minLength: 10,
            maxLength: 10,
            pattern: '^COM-[0-9]{6}$',
            title: '认定编号',
          },
          added: { type: 'integer', title: '新参数' },
        },
        ['category', 'code', 'added'],
      ),
      output: { type: 'string', 'x-qualy-maxScale': 2 },
    }
    expect(contractChanges(before, after)).toEqual([
      {
        kind: 'parameter-changed',
        parameter: 'category',
        title: '成果类别',
        titles: {},
        fields: [{ field: 'enum', before: ['a', 'b'], after: ['a', 'b', 'practice'] }],
      },
      {
        kind: 'parameter-changed',
        parameter: 'code',
        title: '认定编号',
        titles: {},
        fields: [
          { field: 'maxLength', before: 24, after: 10 },
          { field: 'minLength', before: 8, after: 10 },
          { field: 'pattern', before: '^[A-Z]{2}$', after: '^COM-[0-9]{6}$' },
        ],
      },
      { kind: 'parameter-added', parameter: 'added', title: '新参数', titles: {} },
      { kind: 'parameter-removed', parameter: 'gone', title: null, titles: {} },
    ])
  })
})

describe('what changed in a contract read back from storage', () => {
  it('sees no change in the same contract with its keys in another order', () => {
    const schema = {
      input: {
        type: 'object',
        properties: {
          level: {
            type: 'string',
            enum: ['a', 'b'],
            'x-qualy-i18n': { 'zh-CN': { title: '级别', enumLabels: { a: '甲', b: '乙' } } },
          },
        },
        'x-qualy-order': ['level'],
      },
      output: { type: 'string', 'x-qualy-maxScale': 2 },
    }
    const stored = JSON.parse(
      JSON.stringify({
        output: { 'x-qualy-maxScale': 2, type: 'string' },
        input: {
          'x-qualy-order': ['level'],
          properties: {
            level: {
              'x-qualy-i18n': { 'zh-CN': { enumLabels: { b: '乙', a: '甲' }, title: '级别' } },
              enum: ['a', 'b'],
              type: 'string',
            },
          },
          type: 'object',
        },
      }),
    )
    expect(contractChanges(stored, schema)).toEqual([])
  })
})

describe('when a repair is asked for, and when the author decides', () => {
  const formula = [author('市级第一名', 1, '1'), author('市级第三名', 3, '0.6')]

  it('does not call the old formula handed back unchanged a finished change', () => {
    const cases = candidateCases(formula, noChanges, KINDS)
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: true,
      changed: false,
      cases,
      results: [ran('1', '1'), ran('0.6', '0.6')],
    })
    expect(verdict.ready).toBe(false)
    expect(repairProblems('change', verdict, false)).toEqual([{ kind: 'unchanged' }])
  })

  it("holds no repair to the author's old expectation once the model proposes the new one", () => {
    // the rule now drops 0.1 a place: the model says the third place comes to 0.8
    const cases = candidateCases(
      formula,
      {
        caseChanges: [
          { case: 1, kind: 'adjust', input: [], expected: '0.8', reason: '每名递减 0.1' },
        ],
        newCases: [],
      },
      KINDS,
    )
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: true,
      changed: true,
      cases,
      results: [ran('1', '1'), ran('0.8', '0.8')],
    })
    expect(verdict).toMatchObject({ ready: true, authorFailures: [], forAuthor: 1 })
  })

  it("asks a repair for an author's case the candidate broke", () => {
    const cases = candidateCases(formula, noChanges, KINDS)
    const verdict = judgeEdit({
      intent: 'check',
      contractKept: true,
      changed: true,
      cases,
      results: [ran('1', '1'), ran('0.4', '0.6')],
    })
    expect(repairProblems('check', verdict, false)).toEqual([
      {
        kind: 'author-cases-failed',
        failures: [{ name: '市级第三名', expected: '0.6', got: '算得 0.4' }],
      },
    ])
  })

  it("puts the model's own wrong sums to it once, and never holds the code to them", () => {
    const cases = candidateCases(
      formula,
      {
        caseChanges: [],
        newCases: [
          {
            name: '市级集体第六名',
            values: [
              { parameter: 'level', value: 'city' },
              { parameter: 'rank', value: '6' },
              { parameter: 'scoreUnit', value: '0.1' },
            ],
            expected: '0',
            reason: '',
          },
        ],
      },
      KINDS,
    )
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: true,
      changed: true,
      cases,
      results: [ran('1', '1'), ran('0.6', '0.6'), ran('0.5', '0')],
    })
    // nothing of the author's is broken: the disagreement is shown, not repaired against
    expect(verdict).toMatchObject({ ready: false, authorFailures: [], invalidCases: [] })
    expect(repairProblems('change', verdict, false)).toEqual([
      {
        kind: 'model-cases-disagree',
        cases: [{ name: '市级集体第六名', expected: '0', got: '算得 0.5' }],
      },
    ])
    expect(repairProblems('change', verdict, true)).toEqual([])
  })

  it('does not call a case it moved and then got wrong finished', () => {
    // the model moves the input and says the expectation stays; its code disagrees
    const cases = candidateCases(
      formula,
      {
        caseChanges: [
          {
            case: 1,
            kind: 'migrate',
            input: [{ parameter: 'rank', value: '2' }],
            expected: null,
            reason: '名次调整',
          },
        ],
        newCases: [],
      },
      KINDS,
    )
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: true,
      changed: true,
      cases,
      results: [ran('1', '1'), ran('0.9', '0.6')],
    })
    const disagreement = { name: '市级第三名', expected: '0.6', got: '算得 0.9' }
    expect(verdict).toMatchObject({
      ready: false,
      forAuthor: 1,
      authorFailures: [],
      modelDisagreements: [disagreement],
    })
    expect(repairProblems('change', verdict, false)).toEqual([
      { kind: 'model-cases-disagree', cases: [disagreement] },
    ])
  })

  it('asks for a migration of a kept case the new parameters no longer take', () => {
    const cases = candidateCases(formula, noChanges, KINDS)
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: false,
      changed: true,
      cases,
      results: [
        ran('1', '1'),
        { problems: [{ at: 'input', parameter: 'rank', reason: 'maximum' }] },
      ],
    })
    expect(verdict.invalidCases).toEqual([
      { name: '市级第三名', problem: '参数变化后，这条用例的输入不再合规，需要迁移' },
    ])
    expect(verdict.ready).toBe(false)
  })

  it('lets a change move the contract', () => {
    const cases = candidateCases(formula, noChanges, KINDS)
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: false,
      changed: true,
      cases,
      results: [ran('1', '1'), ran('0.6', '0.6')],
    })
    expect(verdict.ready).toBe(true)
  })

  it('spends no repair on a case that did not fit before the candidate either', () => {
    const cases = candidateCases(
      [author('市级第一名', 1, '1'), { ...author('第十一名', 11, '0'), fits: false }],
      noChanges,
      KINDS,
    )
    const verdict = judgeEdit({
      intent: 'check',
      contractKept: true,
      changed: true,
      cases,
      results: [
        ran('1', '1'),
        { problems: [{ at: 'input', parameter: 'rank', reason: 'maximum' }] },
      ],
    })
    expect(verdict).toMatchObject({ ready: true, invalidCases: [], unfitCases: ['第十一名'] })
    expect(repairProblems('check', verdict, false)).toEqual([])
  })

  it('keeps the contract when checking', () => {
    const cases = candidateCases(formula, noChanges, KINDS)
    const verdict = judgeEdit({
      intent: 'check',
      contractKept: false,
      changed: true,
      cases,
      results: [ran('1', '1'), ran('0.6', '0.6')],
    })
    expect(verdict.ready).toBe(false)
    expect(repairProblems('check', verdict, false)).toEqual([{ kind: 'contract-changed' }])
  })
})

describe('what a check is held to', () => {
  const formula = [author('市级第一名', 1, '1'), author('市级第三名', 3, '0.8')]
  const wrongThird = { name: '市级第三名', expected: '0.8', result: ran('0.6', '0.8') }

  it('does not take the removal of an example the formula gets wrong as the formula being right', () => {
    const cases = candidateCases(
      formula,
      {
        caseChanges: [{ case: 1, kind: 'remove', input: [], expected: null, reason: '示例有误' }],
        newCases: [],
      },
      KINDS,
    )
    const verdict = judgeEdit({
      intent: 'check',
      contractKept: true,
      changed: false,
      cases,
      results: [ran('1', '1')],
      originals: [wrongThird],
    })
    expect(verdict).toMatchObject({
      ready: false,
      disputed: [{ name: '市级第三名', expected: '0.8', got: '算得 0.6' }],
    })
    // the model has said what it thinks: the author decides, and no repair is spent on it
    expect(repairProblems('check', verdict, false)).toEqual([])
  })

  it('does not take a new expectation for an example as the formula being right either', () => {
    const cases = candidateCases(
      formula,
      {
        caseChanges: [{ case: 1, kind: 'adjust', input: [], expected: '0.6', reason: '应得有误' }],
        newCases: [],
      },
      KINDS,
    )
    const verdict = judgeEdit({
      intent: 'check',
      contractKept: true,
      changed: false,
      cases,
      results: [ran('1', '1'), ran('0.6', '0.6')],
      originals: [wrongThird],
    })
    expect(verdict.ready).toBe(false)
    expect(verdict.disputed).toHaveLength(1)
  })

  it('leaves a change free to propose new expectations', () => {
    const cases = candidateCases(
      formula,
      {
        caseChanges: [{ case: 1, kind: 'adjust', input: [], expected: '0.6', reason: '规则改了' }],
        newCases: [],
      },
      KINDS,
    )
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: true,
      changed: true,
      cases,
      results: [ran('1', '1'), ran('0.6', '0.6')],
      originals: [wrongThird],
    })
    expect(verdict).toMatchObject({ ready: true })
    expect(verdict.disputed).toBeUndefined()
  })

  it('neither keeps nor breaks a contract there was nothing to hold to, and spends no repair on it', () => {
    const verdict = judgeEdit({
      intent: 'check',
      contractKept: null,
      changed: true,
      cases: candidateCases(formula, noChanges, KINDS),
      results: [ran('1', '1'), ran('0.8', '0.8')],
    })
    expect(verdict).toMatchObject({ ready: true, contractKept: null })
    expect(repairProblems('check', verdict, false)).toEqual([])
  })
})

describe('a result outside what the output allows', () => {
  const formula = [author('市级第一名', 1, '1'), author('市级第三名', 3, '0.6')]
  const outOfBounds: EvaluatedCase = {
    passed: false,
    expected: '0.6',
    problems: [{ at: 'output', reason: 'maximum', constraint: '1' }],
  }

  it('is the code failing an author’s case, never an input to migrate', () => {
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: true,
      changed: true,
      cases: candidateCases(formula, noChanges, KINDS),
      results: [ran('1', '1'), outOfBounds],
    })
    expect(verdict).toMatchObject({
      ready: false,
      invalidCases: [],
      unfitCases: [],
      authorFailures: [
        { name: '市级第三名', expected: '0.6', got: '算出的结果不符合输出约束（maximum 1）' },
      ],
    })
  })

  it('counts against a case that only shows what comes out, too', () => {
    const verdict = judgeEdit({
      intent: 'check',
      contractKept: true,
      changed: false,
      cases: candidateCases(
        [{ ...author('市级第三名', 3, '0.6'), expected: null }],
        noChanges,
        KINDS,
      ),
      results: [{ problems: [{ at: 'output', reason: 'maximum', constraint: '1' }] }],
    })
    expect(verdict.authorFailures).toEqual([
      { name: '市级第三名', expected: '', got: '算出的结果不符合输出约束（maximum 1）' },
    ])
  })

  it('says an expectation the output no longer takes is the expectation', () => {
    const verdict = judgeEdit({
      intent: 'change',
      contractKept: false,
      changed: true,
      cases: candidateCases(formula, noChanges, KINDS),
      results: [
        ran('1', '1'),
        { problems: [{ at: 'expected', reason: 'maximum', constraint: '0.5' }] },
      ],
    })
    expect(verdict.invalidCases).toEqual([
      { name: '市级第三名', problem: '输出约束变化后，这条用例的应得分值不再合规' },
    ])
  })
})

describe('what a change has to have changed', () => {
  const formula = [author('市级第一名', 1, '1')]
  const addFirst = {
    caseChanges: [],
    newCases: [
      {
        name: '市级第一名（新）',
        values: [
          { parameter: 'level', value: 'city' },
          { parameter: 'rank', value: '1' },
          { parameter: 'scoreUnit', value: '0.1' },
        ],
        expected: '1',
        reason: '',
      },
    ],
  }

  it('is done by examples alone when examples were asked for', () => {
    const cases = candidateCases(formula, addFirst, KINDS)
    const verdict = judgeEdit({
      intent: 'change',
      asked: 'examples',
      contractKept: true,
      changed: false,
      examplesChanged: examplesMoved(formula, cases),
      cases,
      results: [ran('1', '1'), ran('1', '1')],
    })
    expect(verdict).toMatchObject({ ready: true, examplesChanged: true })
    expect(repairProblems('change', verdict, false, 'examples')).toEqual([])
  })

  it('is not done when examples were asked for and none moved', () => {
    const cases = candidateCases(formula, noChanges, KINDS)
    const verdict = judgeEdit({
      intent: 'change',
      asked: 'examples',
      contractKept: true,
      changed: false,
      examplesChanged: examplesMoved(formula, cases),
      cases,
      results: [ran('1', '1')],
    })
    expect(verdict.ready).toBe(false)
    expect(repairProblems('change', verdict, false, 'examples')).toEqual([
      { kind: 'examples-unchanged' },
    ])
  })

  it('still holds a rule to the source, whatever the examples did', () => {
    const cases = candidateCases(formula, addFirst, KINDS)
    const verdict = judgeEdit({
      intent: 'change',
      asked: 'rule',
      contractKept: true,
      changed: false,
      examplesChanged: true,
      cases,
      results: [ran('1', '1'), ran('1', '1')],
    })
    expect(verdict.ready).toBe(false)
    expect(repairProblems('change', verdict, false, 'rule')).toEqual([{ kind: 'unchanged' }])
  })

  it('answers a question with nothing changed', () => {
    const verdict = judgeEdit({
      intent: 'change',
      asked: 'question',
      contractKept: true,
      changed: false,
      examplesChanged: false,
      cases: candidateCases(formula, noChanges, KINDS),
      results: [ran('1', '1')],
    })
    expect(verdict.ready).toBe(true)
  })

  it('names the examples it added past what one evaluation runs, instead of dropping them', () => {
    const many = Array.from({ length: 49 }, (_, index) => author(`第 ${index + 1} 条`, 1, '1'))
    const cases = candidateCases(
      many,
      {
        caseChanges: [],
        newCases: [
          { ...addFirst.newCases[0]!, name: '第五十条' },
          { ...addFirst.newCases[0]!, name: '第五十一条' },
        ],
      },
      KINDS,
    )
    expect(cases.cases).toHaveLength(50)
    expect(cases.dropped).toEqual(['第五十一条'])
  })
})

describe('whether a source moved', () => {
  it('does not count the space between what is written', () => {
    expect(sourceMoved('const STEP = { city: 2 }', 'const STEP = {  city:   2 }')).toBe(false)
    expect(sourceMoved('a+b', 'a + b')).toBe(false)
    expect(sourceMoved('x\n\n  y\n', 'x\ny')).toBe(false)
  })

  it('counts what moved inside a string, a template, a pattern or a comment', () => {
    expect(sourceMoved("const p = 'a b'", "const p = 'a  b'")).toBe(true)
    expect(sourceMoved('const t = `a ${b}  c`', 'const t = `a ${b} c`')).toBe(true)
    expect(sourceMoved('const r = /a b/', 'const r = /a  b/')).toBe(true)
    expect(sourceMoved('x // one', 'x // two')).toBe(true)
    // nor is a division read as a pattern
    expect(sourceMoved('const half = a / 2 / b', 'const half = a/2/b')).toBe(false)
  })

  it('does not take two words glued together for the same', () => {
    expect(sourceMoved('return a', 'returna')).toBe(true)
    expect(sourceMoved('const STEP = 2', 'const STEP = 3')).toBe(true)
  })
})

describe('literal edits of an existing formula', () => {
  it('decodes a patch through the structured output codec used by the gateway', () => {
    const response = {
      asked: 'rule',
      sourceTs: '',
      edits: [{ before: 'name', after: 'title' }],
      summary: '修正标题',
      inputChecks: [{ parameter: 'number', value: 'abc', valid: false }],
      caseChanges: [],
      newCases: [],
      excluded: [],
      pending: [],
    }
    const { codec } = OpenAiStructuredOutput.toCodecOpenAI(ModelEdit)
    expect(Schema.decodeSync(codec)(response)).toEqual(response)
  })
  const assemble = (before: string, edits: { before: string; after: string }[]) =>
    completeSource(before, { edits, sourceTs: '' }, false)

  it('resolves out of order against the same base, preserving whitespace and literal replacement text', () => {
    const source = '// note\r\nold\r\nkeep\r\nnext'
    expect(
      assemble(source, [
        { before: 'next', after: '$&' },
        { before: 'old', after: 'next' },
      ]),
    ).toBe('// note\r\nnext\r\nkeep\r\n$&')
    expect(assemble(source, [])).toBe(source)
    expect(assemble(source, [{ before: 'old', after: '' }])).toBe(source.replace('old', ''))
  })
  it('discards the whole set on ambiguous, missing, overlapping or empty anchors', () => {
    for (const before of ['aa', 'xxx', 'abc', 'bc', ' ', '']) {
      expect(
        assemble('aa aaaa abc ', [
          { before: 'abc', after: 'new' },
          { before, after: 'other' },
        ]),
      ).toBeNull()
    }
    expect(assemble('aaaa', [{ before: 'aaa', after: 'new' }])).toBeNull()
    expect(assemble('abc', [{ before: 'abc', after: '' }])).toBeNull()
    expect(assemble('x'.repeat(59999) + 'a', [{ before: 'a', after: 'abc' }])).toBeNull()
  })
  it('accepts a complete module or edits but never both or an edit during full fallback', () => {
    const edits = [{ before: 'x', after: 'y' }]
    expect(completeSource('x', { sourceTs: 'full', edits }, false)).toBeNull()
    expect(completeSource('x', { sourceTs: '', edits }, true)).toBeNull()
    expect(completeSource('x', { sourceTs: 'full', edits: [] }, true)).toBe('full')
    expect(completeSource('x', { sourceTs: 'full', edits: [] }, false)).toBe('full')
  })
})

describe('what the model is told', () => {
  const task = (intent: EditTask['intent'], over: Partial<EditTask> = {}): EditTask => ({
    intent,
    history: [],
    decisions: [],
    changes: null,
    instruction: intent === 'change' ? '市级改为每名递减 0.1 分' : null,
    rule: null,
    replies: [],
    source: 'export default 1\n',
    cases: [author('市级第三名', 3, '0.6')],
    before: [ran('0.6', '0.6')],
    ...over,
  })

  it('uses decimal constants for fixed amounts and asks for the fewest scoring inputs', () => {
    const messages = editPrompt(
      task('create', {
        rule: '正式参加者加 0.2 分，校级第一名另获 0.5 分。',
        source: '',
        cases: [],
        before: [],
      }),
    )
    const system = messages[0]!.content
    const user = messages[1]!.content
    for (const prompt of [system, SYSTEM_PROMPT]) {
      expect(prompt).toContain("q.decimal.fromString('0.2')")
      expect(prompt).not.toContain('input.scoreUnit')
      expect(prompt).not.toContain('没有任何方法能从小数')
    }
    expect(system).toContain('保留已有参数的用途')
    expect(user).toContain('最少事实')
    expect(user).toContain('无需再问是否设奖')
    expect(user).toContain('未获奖时不参与计算')
    expect(user).toContain('不得凭空指定')
    expect(user).toContain('正式参加者加 0.2 分，校级第一名另获 0.5 分。')
  })

  it('retains the actual options once per question, including the current handling', () => {
    const current = '同时计参与分和获奖分'
    const other = '只计获奖分'
    const question = {
      kind: 'ambiguity' as const,
      about: '获奖时如何计分？',
      detail: '当前计入参与分。',
    }
    expect(
      cleanQuestions([
        { ...question, options: [` ${current} `, other, current, '  '] },
        { ...question, options: [] },
        { ...question, options: [other, current] },
      ]).map((one) => one.options),
    ).toEqual([[current, other], [], [other, current]])

    const [system, user] = editPrompt(
      task('change', {
        history: [{ instruction: null, replies: [] }],
        instruction: null,
        replies: [{ ...question, question: 'round:0', choice: current, kept: false, note: '' }],
      }),
    )
    expect(system!.content).toContain('第一项写明当前做法')
    expect(user!.content).toContain(`选择「${current}」`)
    expect(user!.content).not.toContain(`改为「${current}」`)
    expect(user!.content).not.toContain('只答复了待确认事项')
  })

  it('says what the exchange asked for before, and which examples the author left alone', () => {
    const text = JSON.stringify(
      editPrompt(
        task('change', {
          history: [{ instruction: '只计算科研立项一行', replies: [] }],
          instruction: null,
          replies: [
            {
              question: '',
              about: '第七名以后',
              detail: '',
              choice: null,
              kept: false,
              note: '递减到零为止',
            },
          ],
          cases: [
            { ...author('市级第三名', 3, '0.6'), declined: true },
            { ...author('市级第六名', 6, '0.5'), origin: 'model' },
          ],
          before: [ran('0.8', '0.6'), ran('0.5', '0.5')],
        }),
      ),
    )
    expect(text).toContain('第 1 轮　作者：只计算科研立项一行')
    expect(text).toContain('关于「第七名以后」：递减到零为止')
    // the example the author kept is said to stay; the one still waiting is said to be the model's
    expect(text).toMatch(/编号 0「市级第三名」[^\n]*作者没有采用/)
    expect(text).toMatch(/编号 1「市级第六名」[^\n]*作者尚未确认/)
  })

  it('never tells a change to hand the formula back as it was', () => {
    const text = JSON.stringify(editPrompt(task('change')))
    expect(text).toContain('市级改为每名递减 0.1 分')
    expect(text).not.toContain('原样交回')
    expect(text).toContain('编号 0「市级第三名」')
  })

  it('names an example by its name, or by its place where it has none', () => {
    const text = JSON.stringify(
      editPrompt(task('change', { cases: [{ ...author('', 3, '0.6') }], before: [ran('0.6')] })),
    )
    expect(text).toContain('编号 0「示例 1」')
    // and asks the model to do the same, rather than speak of numbers
    expect(text).toContain('不要写编号')
  })

  it('tells a repair what the last answer did with the cases', () => {
    const text = JSON.stringify(
      editPrompt(task('change'), {
        source: 'export default 2\n',
        problems: [
          {
            kind: 'model-cases-disagree',
            cases: [{ name: '市级第三名', expected: '0.7', got: '算得 0.8' }],
          },
        ],
        answer: {
          caseChanges: [
            {
              case: 0,
              kind: 'migrate',
              input: [{ parameter: 'rank', value: '3' }],
              expected: '0.7',
              reason: '名次超出范围，改为第三名',
            },
          ],
          newCases: [],
        },
      }),
    )
    expect(text).toContain('你上一份候选对用例的处理')
    expect(text).toContain('「市级第三名」migrate，输入 rank=3，应得 0.7：名次超出范围，改为第三名')
  })

  it('tells a check to keep the parameters, and to leave a sound formula as it is', () => {
    expect(JSON.stringify(editPrompt(task('check')))).toContain('原样交回')
  })
})
