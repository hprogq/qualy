import { describe, expect, it } from 'vitest'
import { loadProgram, type ProgramAnswer } from '@qualy/program'
import { op, programOf, wordsOf } from '@qualy/program/testkit'
import { normalizeInputSchema, type InputSchema } from '@qualy/value-schema'
import {
  FORMULA_STATUS,
  REFUSAL_LIMIT,
  parameterIssues,
  parameterOrder,
  programValues,
  readFormulaAnswer,
} from '../src/language/index.ts'
import { runFormula } from '../src/language/run.ts'

// What every language is held to, seen without any: the programs here are put
// together by hand.

const parameters = (properties: InputSchema['properties'], order?: readonly string[]) =>
  normalizeInputSchema({
    type: 'object',
    additionalProperties: false,
    properties,
    required: Object.keys(properties),
    ...(order === undefined ? {} : { 'x-qualy-order': order }),
  })

describe('the parameters of a formula', () => {
  it('are named so that every language can take the name over', () => {
    const named = (name: string, option = 'one') =>
      parameterIssues({
        type: 'object',
        additionalProperties: false,
        properties: { [name]: { type: 'string', enum: [option] } },
        required: [name],
      }).map(({ path, reason }) => `${path}: ${reason}`)
    for (const name of ['level', 'award_level', 'level_1', 'level1', 'a']) {
      expect(named(name), name).toEqual([])
      expect(named('kind', name), name).toEqual([])
    }
    for (const name of ['awardLevel', 'Level', 'a__b', 'a_']) {
      expect(named(name), name).toEqual([`properties.${name}: formula-name-invalid`])
    }
    for (const name of ['awardLevel', '1st', 'a__b', 'a_', 'paper-core', '等级', 'a b']) {
      expect(named('kind', name), name).toEqual([
        `properties.kind.enum.${name}: formula-name-invalid`,
      ])
    }
  })

  it('are told everything that is wrong with them at once', () => {
    const issues = parameterIssues({
      type: 'object',
      additionalProperties: false,
      properties: {
        Count: { type: 'integer', minimum: 9, maximum: 1 },
        grade: { type: 'string', enum: ['1st', 'gold', 'gold'] },
      },
      required: ['Count', 'grade'],
    }).map(({ path, reason }) => `${path}: ${reason}`)
    expect(issues.toSorted()).toEqual([
      'properties.Count: bounds-inverted',
      'properties.Count: formula-name-invalid',
      'properties.grade.enum.1st: formula-name-invalid',
      'properties.grade.enum: choice-duplicate',
    ])
  })

  it('are no parameters at all when the schema is none', () => {
    const none = [
      null,
      'words',
      { type: 'object' },
      { properties: [] },
      { properties: { count: null, grade: { enum: 'gold' }, level: { enum: [1, null] } } },
    ]
    for (const one of none) expect(parameterIssues(one), JSON.stringify(one)).not.toEqual([])
  })

  it('reach the program by name, whatever order they are shown in', () => {
    const shown = parameters(
      {
        words: { type: 'string' },
        count: { type: 'integer', minimum: -9, maximum: 9 },
        active: { type: 'boolean' },
        rate: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2 },
      },
      ['words', 'rate', 'count', 'active'],
    )
    expect(parameterOrder(shown)).toEqual(['active', 'count', 'rate', 'words'])
    expect(programValues(shown, { words: ' 三 ', rate: '0.5', count: -7, active: false })).toEqual([
      'false',
      '-7',
      '0.5',
      ' 三 ',
    ])
    expect(() =>
      programValues(shown, { words: 'a', rate: '0.5', count: '7', active: true }),
    ).toThrow(TypeError)
  })
})

describe('what a program answered', () => {
  const read = (status: number, text: string) =>
    readFormulaAnswer({ status, text } satisfies ProgramAnswer)

  it('is an amount only when it is a score', () => {
    expect(read(FORMULA_STATUS.amount, '-12.5')).toEqual({ outcome: 'amount', amount: '-12.5' })
    expect(read(FORMULA_STATUS.amount, '1.50')).toEqual({ outcome: 'amount', amount: '1.5' })
    expect(read(FORMULA_STATUS.amount, '-0')).toEqual({ outcome: 'amount', amount: '0' })
    for (const text of ['', '0.00001', '1e3', 'NaN', '9'.repeat(40), ' 1']) {
      const answer = read(FORMULA_STATUS.amount, text)
      expect(answer.outcome === 'failed' && answer.failure.kind, text).toBe('amount-invalid')
    }
  })

  it('is a refusal in words that can be shown and kept', () => {
    const reason = (text: string) => {
      const answer = read(FORMULA_STATUS.refused, text)
      return answer.outcome === 'refused' ? answer.reason : answer.outcome
    }
    expect(reason('材料不足 🏅\n请补充')).toBe('材料不足 🏅\n请补充')
    expect(reason('a\0b\ud83c')).toBe('ab')
    expect(reason('\udfc5a')).toBe('\ufffda')
    // cut before the character the limit falls into
    expect(reason(`${'x'.repeat(REFUSAL_LIMIT - 1)}🏅`)).toBe('x'.repeat(REFUSAL_LIMIT - 1))
  })

  it('is nothing at all under any other status', () => {
    expect(read(2, '1')).toEqual({ outcome: 'failed', failure: { kind: 'no-answer' } })
    expect(read(-1, '')).toEqual({ outcome: 'failed', failure: { kind: 'no-answer' } })
  })
})

describe('running a formula', () => {
  const nothing = parameters({})

  it('gives what the program said, and says how it failed', () => {
    const refusing = programOf({
      run: [...op.constant(64), ...op.globalSet(1), ...op.constant(FORMULA_STATUS.refused)],
      data: [{ at: 64, bytes: wordsOf('没有证明材料') }],
    })
    expect(runFormula(loadProgram(refusing), nothing, {})).toEqual({
      outcome: 'refused',
      reason: '没有证明材料',
    })
    expect(runFormula(loadProgram(programOf({ run: op.unreachable })), nothing, {})).toEqual({
      outcome: 'failed',
      failure: { kind: 'broke' },
    })
  })
})
