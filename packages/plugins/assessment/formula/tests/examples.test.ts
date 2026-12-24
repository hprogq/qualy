import { Schema } from 'effect'
import { normalizeInputSchema } from '@qualy/value-schema'
import { describe, expect, it } from 'vitest'
import {
  examine,
  exampleProblems,
  passes,
  type ExampleOutcome,
  type ExampleReport,
} from '../src/examples.ts'
import { exampleReport } from '../src/wire.ts'

// Whether an example can be asked and whether its answer is right: the one
// reading the author's page and the server share.

const parameters = normalizeInputSchema({
  type: 'object',
  properties: {
    level: { type: 'string', enum: ['first', 'second'] },
    points: {
      type: 'string',
      format: 'qualy-decimal',
      'x-qualy-maxScale': 2,
      'x-qualy-minimum': '0.00',
      'x-qualy-maximum': '10.00',
    },
  },
  required: ['level', 'points'],
  additionalProperties: false,
})

describe('an example of a formula', () => {
  const input = { level: 'first', points: '3.00' }

  it('can be asked when its values are what the parameters admit', () => {
    expect(exampleProblems(parameters, { input, expected: '3' })).toEqual([])
    // one that expects nothing yet is tried, not checked
    expect(exampleProblems(parameters, { input })).toEqual([])
  })

  it('says which value is refused, by which rule', () => {
    expect(
      exampleProblems(parameters, { input: { level: 'third', points: '12.00' }, expected: '1' }),
    ).toEqual([
      { at: 'input', parameter: 'level', reason: 'enum', constraint: expect.any(String) },
      { at: 'input', parameter: 'points', reason: 'x-qualy-maximum', constraint: '10' },
    ])
    expect(exampleProblems(parameters, { input: { level: 'first' } })).toMatchObject([
      { at: 'input', reason: 'required' },
    ])
    expect(exampleProblems(parameters, { input: null })).toMatchObject([
      { at: 'input', reason: 'type' },
    ])
  })

  it('has to expect what can be a score', () => {
    expect(exampleProblems(parameters, { input, expected: '1.23456' })).toMatchObject([
      { at: 'expected', reason: 'x-qualy-maxScale', constraint: '4' },
    ])
    expect(exampleProblems(parameters, { input, expected: '' })).toMatchObject([{ at: 'expected' }])
  })

  it('is right when it comes to the amount, however that was typed', () => {
    expect(passes('3.00', { outcome: 'amount', amount: '3' })).toBe(true)
    expect(passes('3', { outcome: 'amount', amount: '3.5' })).toBe(false)
    expect(passes('', { outcome: 'amount', amount: '0' })).toBe(false)
    expect(passes('3', { outcome: 'refused', reason: '3' })).toBe(false)
    expect(passes('3', { outcome: 'not-run' })).toBe(false)
  })

  it('crosses the wire as it is, whatever became of it', () => {
    const row = { name: 'one', expected: '3' }
    const reports: readonly ExampleReport[] = [
      { ...row, outcome: 'amount', amount: '3' },
      { ...row, outcome: 'refused', reason: '材料不足' },
      { ...row, outcome: 'failed', failure: { kind: 'overrun' } },
      { ...row, outcome: 'failed', failure: { kind: 'too-slow' } },
      {
        ...row,
        outcome: 'failed',
        failure: { kind: 'amount-invalid', amount: '1.23456', reason: 'x-qualy-maxScale' },
      },
      { ...row, outcome: 'invalid', problems: exampleProblems(parameters, { input: {} }) },
      { ...row, outcome: 'not-run' },
    ]
    for (const report of reports) {
      expect(Schema.decodeUnknownSync(exampleReport)(JSON.parse(JSON.stringify(report)))).toEqual(
        report,
      )
    }
  })
})

describe('a round of examples', () => {
  const input = { level: 'first', points: '3.00' }
  const other = { level: 'second', points: '1.00' }
  const refused = { level: 'third', points: '1.00' }

  /** drives a round with these answers, and tells what was asked */
  const round = (
    examples: Parameters<typeof examine>[1],
    answers: readonly ExampleOutcome[],
  ): readonly [asked: readonly unknown[], outcomes: readonly ExampleOutcome[]] => {
    const asked: unknown[] = []
    const going = examine(parameters, examples)
    let step = going.next()
    while (step.done !== true) {
      asked.push(step.value)
      step = going.next(answers[asked.length - 1]!)
    }
    return [asked, step.value]
  }

  it('asks what can be asked, in order', () => {
    const three = { outcome: 'amount', amount: '3' } as const
    const no = { outcome: 'refused', reason: 'no' } as const
    expect(round([{ input }, { input: refused }, { input: other }], [three, no])).toEqual([
      [input, other],
      [three, { outcome: 'invalid', problems: expect.any(Array) }, no],
    ])
    expect(round([], [])).toEqual([[], []])
  })

  it('ends with the first that does not come to an end', () => {
    const endless = { outcome: 'failed', failure: { kind: 'overrun' } } as const
    const broke = { outcome: 'failed', failure: { kind: 'broke' } } as const
    expect(round([{ input }, { input }, { input }, { input: refused }], [broke, endless])).toEqual([
      [input, input],
      [broke, endless, { outcome: 'not-run' }, { outcome: 'invalid', problems: expect.any(Array) }],
    ])
  })
})
