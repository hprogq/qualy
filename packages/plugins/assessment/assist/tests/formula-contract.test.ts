import { describe, expect, it } from 'vitest'
import { assembleSource, contractSource } from '../src/formula-contract.ts'

// The contract written back as source. That what is written compiles to the
// same contract, words and all, is held where a compiler is at hand: the
// formula evaluation checks it for every task before anything is judged.

const input = {
  type: 'object',
  properties: {
    level: {
      type: 'string',
      enum: ['national', 'city'],
      'x-qualy-enumLabels': { national: '国家级', city: '市级' },
      title: '级别',
    },
    rank: { type: 'integer', minimum: 1, maximum: 6, title: '名次' },
    unit: {
      type: 'string',
      format: 'qualy-decimal',
      'x-qualy-maxScale': 1,
      'x-qualy-minimum': '0.1',
      'x-qualy-maximum': '0.1',
      title: '分值单位',
      'x-qualy-i18n': { 'en-US': { title: 'Unit' } },
    },
    team: { type: 'boolean' },
  },
  required: ['level', 'rank', 'unit', 'team'],
  additionalProperties: false,
  'x-qualy-order': ['rank', 'level', 'unit', 'team'],
}

const output = {
  type: 'string',
  format: 'qualy-decimal',
  'x-qualy-maxScale': 2,
  'x-qualy-minimum': '-99999999.99',
  'x-qualy-maximum': '99999999.99',
}

describe("a formula's contract as source", () => {
  it('writes each parameter with its constructor, in the order people see them', () => {
    const written = contractSource(input, output)
    expect(written).toEqual({
      ok: true,
      source: [
        '  input: Schema.input({',
        '    rank: Schema.integer({ minimum: 1, maximum: 6, title: "名次" }),',
        '    level: Schema.choice({"national":"国家级","city":"市级"}, { title: "级别" }),',
        '    unit: Schema.decimal({ maxScale: 1, minimum: "0.1", maximum: "0.1", title: "分值单位", i18n: {"en-US":{"title":"Unit"}} }),',
        '    team: Schema.boolean(),',
        '  }),',
        '  output: Schema.decimal({ maxScale: 2, minimum: "-99999999.99", maximum: "99999999.99" }),',
      ].join('\n'),
    })
  })

  it('refuses what the constructors cannot say, rather than saying something else', () => {
    const dated = {
      ...input,
      properties: {
        ...input.properties,
        on: { type: 'string', format: 'date', 'x-qualy-dateMinimum': '2026-01-01' },
      },
      'x-qualy-order': [...input['x-qualy-order'], 'on'],
    }
    expect(contractSource(dated, output)).toEqual({
      ok: false,
      reason: 'on: cannot write x-qualy-dateMinimum',
    })
    const unlabelled = {
      ...input,
      properties: { ...input.properties, level: { type: 'string', enum: ['national'] } },
    }
    expect(contractSource(unlabelled, output)).toMatchObject({ ok: false })
  })

  it('puts the import, the declarations and the run around the contract', () => {
    expect(assembleSource('  input: X,\n  output: Y,', 'const A = 1', '(input, q) => q.fail("x")'))
      .toBe(`import { Schema, defineFormula } from '@qualy/formula'

const A = 1

export default defineFormula({
  input: X,
  output: Y,
  run: (input, q) => q.fail("x"),
})
`)
  })
})
