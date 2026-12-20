import { describe, expect, it } from 'vitest'
import { contractOfSpec, type ParameterSpec } from '../src/formula-proposal.ts'

// A new formula's contract, written from what a person settled. That what
// is written compiles to the contract it says is held where a compiler is:
// the service compiles it once before any source is asked for.

const choice = (name: string, options: readonly [string, string][]): ParameterSpec => ({
  name,
  kind: 'choice',
  title: name === 'level' ? '级别' : '类别',
  description: '',
  options: options.map(([key, label]) => ({ key, label })),
  minimum: null,
  maximum: null,
  maxScale: null,
})

const rank: ParameterSpec = {
  name: 'rank',
  kind: 'integer',
  title: '名次',
  description: '由审核认定',
  options: [],
  minimum: '1',
  maximum: '6',
  maxScale: null,
}

describe("a new formula's contract from its settled parameters", () => {
  it('writes each parameter as its author settled it', () => {
    const written = contractOfSpec({
      parameters: [
        choice('level', [
          ['national', '国家级'],
          ['city', '市级'],
        ]),
        rank,
      ],
      outputMaxScale: 2,
    })
    expect(written).toMatchObject({
      ok: true,
      source: [
        '  input: Schema.input({',
        "    level: Schema.choice({ national: '国家级', city: '市级' }, { title: '级别' }),",
        "    rank: Schema.integer({ minimum: 1, maximum: 6, title: '名次', description: '由审核认定' }),",
        '  }),',
        '  output: Schema.scoreAmount({ maxScale: 2 }),',
      ].join('\n'),
    })
  })

  it('says which parameter cannot be written, and why', () => {
    const written = contractOfSpec({
      parameters: [
        choice('level', [['national', '国家级']]),
        choice('kind', [
          ['a', '甲'],
          ['b', '甲'],
        ]),
        { ...rank, minimum: '7' },
        { ...rank, name: 'unit', kind: 'decimal', minimum: '0.15', maximum: '1', maxScale: 1 },
        { ...rank },
      ],
      outputMaxScale: 2,
    })
    expect(written).toEqual({
      ok: false,
      problems: [
        { parameter: 'level', reason: 'choice-options' },
        { parameter: 'kind', reason: 'duplicate-option' },
        { parameter: 'rank', reason: 'bounds' },
        { parameter: 'unit', reason: 'bounds' },
        { parameter: 'rank', reason: 'duplicate-name' },
      ],
    })
  })
})
