import { loadProgram } from '@qualy/program'
import { normalizeInputSchema } from '@qualy/value-schema'
import { describe, expect, it } from 'vitest'
import { runFormula } from '../src/language/index.ts'
import { compilePlain } from '../src/testkit/plain.ts'

// The language the other suites write their formulas in. It is held to its
// own words here, so that none of them is about it.

const parameters = normalizeInputSchema({
  type: 'object',
  properties: {
    level: { type: 'string', enum: ['first', 'second', 'third'] },
    points: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2 },
    late: { type: 'boolean' },
  },
  required: ['level', 'points', 'late'],
  additionalProperties: false,
})

const answered = (source: string, input: Record<string, unknown>) => {
  const { program, problems } = compilePlain({ source, parameters })
  if (program === null) throw new Error(JSON.stringify(problems))
  return runFormula(loadProgram(program), parameters, input)
}

describe('the language of these tests', () => {
  const given = { level: 'first', points: '2.5', late: false }

  it('answers by the first line that applies', () => {
    const source = `
      # a prize
      when late is true: refuse 逾期
      when level is first: give 3
      when level is second: give points
      give 0`
    expect(answered(source, given)).toEqual({ outcome: 'amount', amount: '3' })
    expect(answered(source, { ...given, level: 'second' })).toEqual({
      outcome: 'amount',
      amount: '2.5',
    })
    expect(answered(source, { ...given, level: 'third' })).toEqual({
      outcome: 'amount',
      amount: '0',
    })
    expect(answered(source, { ...given, late: true })).toEqual({
      outcome: 'refused',
      reason: '逾期',
    })
  })

  it('fails in the ways a program can', () => {
    const failure = (kind: string) => ({ outcome: 'failed', failure: { kind } })
    expect(answered('trap', given)).toEqual(failure('broke'))
    expect(answered('deep', given)).toEqual(failure('too-deep'))
    expect(answered('when level is second: give 1', given)).toEqual(failure('no-answer'))
  })

  it('says where a line means nothing', () => {
    const wrong = (source: string) => compilePlain({ source, parameters }).problems
    expect(wrong('give 1\n  give size')).toEqual([
      {
        severity: 'error',
        at: { line: 2, column: 8, endLine: 2, endColumn: 12 },
        code: 'no-parameter',
        message: 'There is no parameter called size.',
      },
    ])
    expect(wrong('add 1').map(({ code }) => code)).toEqual(['no-rule'])
    expect(wrong('give').map(({ code }) => code)).toEqual(['no-rule'])
    expect(wrong('').map(({ code }) => code)).toEqual(['empty'])
    expect(wrong('give 1').map(({ severity }) => severity)).toEqual([
      'warning',
      'warning',
      'warning',
    ])
  })
})
