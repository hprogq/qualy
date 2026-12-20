import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import {
  FormulaAuthoringBusy,
  FormulaContractInvalid,
  FormulaTypecheckFailed,
  MAX_EVALUATION_CASES,
  type DraftPreview,
} from '@qualy/plugin-assessment-formula/plugin'
import {
  FormulaAnswer,
  failureOwner,
  firstPrompt,
  holdoutPassed,
  judgeEvaluation,
  mergeCases,
  refusalView,
  refusedRound,
  repairPrompt,
  schemasOf,
  type ContractParameter,
  type ExpectedCase,
  type FormulaTask,
} from '../src/formula-candidate.ts'

// The formula candidate's own rules, without a compiler or a model: what a
// model may answer, how its answer and the confirmed cases become one
// evaluation, and how an evaluation's answer is read.

const parameters: readonly ContractParameter[] = [
  { name: 'level', kind: 'choice', meaning: '课题级别' },
  { name: 'ordinal', kind: 'integer', meaning: '参与序位' },
  { name: 'scoreUnit', kind: 'decimal', meaning: '分值单位' },
]

const task: FormulaTask = {
  rule: '国家级主持人 5 分。',
  scope: '按级别与身份查表。',
  contractSource: 'input: Schema.input({}),\noutput: Schema.scoreAmount(),',
  parameters,
}

const confirmed = (count: number): ExpectedCase[] =>
  Array.from({ length: count }, (_, index) => ({
    name: `确认 ${index}`,
    input: { level: 'national', ordinal: 1, scoreUnit: '0.1' },
    expected: '5',
  }))

const suggestion = (name: string, values: Record<string, string>, expected = '5') => ({
  name,
  values: Object.entries(values).map(([parameter, value]) => ({ parameter, value })),
  expected,
})

const fixed = { contractSha256: 'fixed', schemas: schemasOf({}, {}) }

// the contract's schemas are the evaluator's business; only its identity is read here
const preview = {
  sourceSha256: 's',
  contractSha256: 'fixed',
  inputSchema: {},
  outputSchema: {},
} as unknown as DraftPreview

describe('what a model may answer', () => {
  const answer = (cases: number, expected = '3.5') => ({
    declarations: '',
    run: '(input) => input.value',
    suggestedCases: Array.from({ length: cases }, (_, index) =>
      suggestion(`建议 ${index}`, { level: 'national' }, expected),
    ),
    excluded: [],
    pending: [{ kind: 'assumption', about: '递减到零以下', detail: '按零分计' }],
  })

  it('takes a handful of suggestions, each with a canonical amount', () => {
    expect(
      Schema.decodeUnknownSync(FormulaAnswer)(answer(10) as unknown).suggestedCases,
    ).toHaveLength(10)
    expect(() => Schema.decodeUnknownSync(FormulaAnswer)(answer(11) as unknown)).toThrow()
    expect(() => Schema.decodeUnknownSync(FormulaAnswer)(answer(1, '3.5分') as unknown)).toThrow()
    expect(() => Schema.decodeUnknownSync(FormulaAnswer)(answer(1, '3.12345') as unknown)).toThrow()
  })
})

describe('one evaluation from confirmed cases and suggestions', () => {
  it('runs the confirmed cases first and converts suggestions by the contract', () => {
    const merged = mergeCases(
      confirmed(2),
      [suggestion('省部级', { level: 'provincial', ordinal: '2', scoreUnit: '0.1' }, '3')],
      parameters,
    )
    expect(merged).toEqual({
      ok: true,
      confirmedCount: 2,
      omitted: [],
      cases: [
        { input: { level: 'national', ordinal: 1, scoreUnit: '0.1' }, expected: '5' },
        { input: { level: 'national', ordinal: 1, scoreUnit: '0.1' }, expected: '5' },
        { input: { level: 'provincial', ordinal: 2, scoreUnit: '0.1' }, expected: '3' },
      ],
    })
  })

  it('leaves out a suggestion that names the contract wrongly, and says why', () => {
    const merged = mergeCases(
      confirmed(1),
      [
        suggestion('少一个', { level: 'national', ordinal: '1' }),
        suggestion('多一个', { level: 'national', ordinal: '1', scoreUnit: '0.1', extra: 'x' }),
        suggestion('不是整数', { level: 'national', ordinal: '1.5', scoreUnit: '0.1' }),
      ],
      parameters,
    )
    expect(merged.ok && merged.omitted).toEqual([
      { name: '少一个', reason: 'missing:scoreUnit' },
      { name: '多一个', reason: 'unknown:extra' },
      { name: '不是整数', reason: 'not-integer:ordinal' },
    ])
    expect(merged.ok && merged.cases).toHaveLength(1)
  })

  it('leaves out a suggestion that repeats an input, as the caller reads inputs', () => {
    const decimalAware = (input: Readonly<Record<string, unknown>>) =>
      JSON.stringify({ ...input, scoreUnit: String(Number(input['scoreUnit'])) })
    const merged = mergeCases(
      confirmed(1),
      [
        suggestion('同一输入', { level: 'national', ordinal: '1', scoreUnit: '0.10' }),
        suggestion('新输入', { level: 'provincial', ordinal: '1', scoreUnit: '0.1' }, '4'),
        suggestion('又是新输入', { level: 'provincial', ordinal: '1', scoreUnit: '0.1' }, '4'),
      ],
      parameters,
      decimalAware,
    )
    expect(merged.ok && merged.omitted).toEqual([
      { name: '同一输入', reason: 'duplicate' },
      { name: '又是新输入', reason: 'duplicate' },
    ])
    expect(merged.ok && merged.cases).toHaveLength(2)
  })

  it('never cuts the confirmed cases short, and says which suggestions found no room', () => {
    expect(mergeCases(confirmed(MAX_EVALUATION_CASES + 1), [], parameters)).toEqual({
      ok: false,
      reason: 'confirmed-too-many',
      count: MAX_EVALUATION_CASES + 1,
    })
    const full = mergeCases(
      confirmed(MAX_EVALUATION_CASES),
      [suggestion('放不下', { level: 'provincial', ordinal: '1', scoreUnit: '0.1' })],
      parameters,
    )
    expect(full.ok && full.cases).toHaveLength(MAX_EVALUATION_CASES)
    expect(full.ok && full.omitted).toEqual([{ name: '放不下', reason: 'no-room' }])
  })
})

describe('reading an evaluation', () => {
  const merged = (count: number, suggested = 0) => {
    const result = mergeCases(
      confirmed(count),
      Array.from({ length: suggested }, (_, index) =>
        suggestion(`建议 ${index}`, {
          level: 'national',
          ordinal: String(index + 2),
          scoreUnit: '0.1',
        }),
      ),
      parameters,
    )
    if (!result.ok) throw new Error('unexpected')
    return result
  }

  it('passes the regression only when every confirmed case passed', () => {
    const passed = judgeEvaluation(
      { ...preview, results: [{ passed: true }, { passed: true }, { passed: false }] },
      merged(2, 1),
      confirmed(2),
      fixed,
    )
    expect(passed).toMatchObject({
      compiled: true,
      contractKept: true,
      regressionPassed: true,
      confirmedPassed: 2,
      suggestedRun: 1,
      suggestedPassed: 0,
      feedback: undefined,
    })
  })

  it('counts a case that only ran, or a missing answer, as not passed', () => {
    const ranOnly = judgeEvaluation(
      { ...preview, results: [{ passed: true }, { actual: '5' }] },
      merged(2),
      confirmed(2),
      fixed,
    )
    expect(ranOnly.regressionPassed).toBe(false)
    expect(ranOnly.feedback).toMatchObject({
      kind: 'cases-failed',
      failures: [{ case: { name: '确认 1' } }],
    })
    const short = judgeEvaluation(
      { ...preview, results: [{ passed: true }] },
      merged(2),
      confirmed(2),
      fixed,
    )
    expect(short.regressionPassed).toBe(false)
    const none = judgeEvaluation({ ...preview, results: [] }, merged(0), [], fixed)
    expect(none.regressionPassed).toBe(false)
  })

  it('fails a candidate that changed the contract, whatever its cases said', () => {
    const changed = judgeEvaluation(
      { ...preview, contractSha256: 'other', results: [{ passed: true }] },
      merged(1),
      confirmed(1),
      fixed,
    )
    expect(changed).toMatchObject({
      contractKept: false,
      regressionPassed: false,
      feedback: { kind: 'contract-changed' },
    })
  })

  it('judges held-back cases on their own, all of them', () => {
    expect(holdoutPassed(confirmed(2), [{ passed: true }, { passed: true }]).all).toBe(true)
    expect(holdoutPassed(confirmed(2), [{ passed: true }]).all).toBe(false)
    expect(holdoutPassed(confirmed(2), [{ passed: true }, { actual: '5' }]).all).toBe(false)
    expect(holdoutPassed([], []).all).toBe(false)
  })

  it('tells the formula, the infrastructure and the caller apart', () => {
    expect(failureOwner('ASSESSMENT_FORMULA_AUTHORING_BUSY')).toBe('infrastructure')
    expect(failureOwner('ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE')).toBe('infrastructure')
    expect(failureOwner('ASSESSMENT_FORMULA_TYPECHECK_FAILED')).toBe('formula')
    expect(failureOwner('ASSESSMENT_FORMULA_SOURCE_REFUSED')).toBe('formula')
    expect(failureOwner('ASSESSMENT_FORMULA_TESTS_TOO_LARGE')).toBe('caller')
    expect(failureOwner('ACCESS_DENIED')).toBe('caller')
    expect(refusalView(new FormulaAuthoringBusy())).toBeUndefined()
  })

  it('keeps of a refusal only the fields it names', () => {
    const view = refusalView(
      new FormulaContractInvalid({
        issues: [{ path: '/output', reason: 'not-a-score' }],
        detail: 'what the guest threw',
      }),
    )
    expect(view).toStrictEqual({
      tag: 'ASSESSMENT_FORMULA_CONTRACT_INVALID',
      issues: [{ path: '/output', reason: 'not-a-score' }],
    })
  })
})

describe('what a repair is told', () => {
  it('shows the last source, the compiler rows and the confirmed cases, unchanged', () => {
    const refusal = refusalView(
      new FormulaTypecheckFailed({
        diagnostics: [{ line: 8, column: 3, code: 'TS2322', message: 'not a Decimal' }],
        truncated: false,
      }),
    )!
    const messages = repairPrompt(
      task,
      confirmed(1),
      'SOURCE-ONE',
      refusedRound(refusal, 1).feedback,
    )
    const last = messages.at(-1)!.content
    expect(last).toContain('SOURCE-ONE')
    expect(last).toContain('第 8 行第 3 列 TS2322：not a Decimal')
    // the request it repairs is the first one, confirmed cases and all
    expect(messages.slice(0, 2)).toEqual(firstPrompt(task, confirmed(1)))
    expect(messages[1]!.content).toContain('确认 0')
  })

  it('asks for a review when there is nothing wrong to report', () => {
    const messages = repairPrompt(task, confirmed(1), 'SOURCE', undefined)
    expect(messages.at(-1)!.content).toContain('SOURCE')
    expect(messages.at(-1)!.content).toContain('复核')
  })

  it('names each confirmed case that came out wrong, with what came out', () => {
    const [one] = confirmed(1)
    const messages = repairPrompt(task, [one!], 'SOURCE', {
      kind: 'cases-failed',
      failures: [{ case: one!, result: { passed: false, expected: '5', actual: '4' } }],
    })
    expect(messages.at(-1)!.content).toContain('应得 5，实际得 4')
  })
})
