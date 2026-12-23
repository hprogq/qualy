import { Effect, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import type { CompiledCalculator, FrozenCalculatorContract } from '../src/plugin.ts'
import { lookup1 } from '../src/scoring/lookup.ts'
import {
  TABLE_COLUMNS_MOST,
  TABLE_ROWS_MOST,
  tableIssues,
  tableOf,
  type ScoreTable,
} from '../src/scoring/score-table.ts'

// The amount a table gives, from the table as an administrator fills it in to
// the cell a record's determinations pick.

const option = (value: string, label: string) => ({ value, label })

const contest: ScoreTable = {
  axes: [
    {
      key: 'level',
      title: '竞赛级别',
      options: [option('national', '国家级'), option('provincial', '省级')],
    },
    {
      key: 'place',
      title: '获奖等级',
      options: [option('first', '一等奖'), option('second', '二等奖'), option('third', '三等奖')],
    },
  ],
  amounts: [
    ['8', '6.50', '4'],
    ['5.00', '3', '0'],
  ],
}

const posts: ScoreTable = {
  axes: [
    { key: 'post', title: '职务', options: [option('lead', '负责人'), option('member', '成员')] },
  ],
  amounts: [['1.5'], ['-0.5']],
}

const host = { tenantId: 't', batchId: 'b' }
const bound = Effect.runSync(lookup1.bind)

const compiled = (table: ScoreTable): CompiledCalculator =>
  Effect.runSync(
    Schema.decodeUnknownEffect(lookup1.configSchema as Schema.Codec<unknown>)(table).pipe(
      Effect.flatMap((config) => bound.compile(config, host)),
    ),
  )

const accepted = (table: unknown): boolean =>
  Schema.decodeUnknownExit(lookup1.configSchema as Schema.Codec<unknown>)(table)._tag === 'Success'

/** what a plan would hold of it, once stored and read back */
const frozen = (table: ScoreTable): FrozenCalculatorContract =>
  JSON.parse(JSON.stringify(compiled(table))) as FrozenCalculatorContract

const amount = (from: FrozenCalculatorContract, input: Record<string, unknown>) =>
  Effect.runSync(
    bound.prepare(from, host).pipe(
      Effect.flatMap((ready) => ready.evaluate(input)),
      Effect.result,
      Effect.map((one) => (one._tag === 'Success' ? one.success : one.failure._tag)),
    ),
  )

describe('a table that can be used', () => {
  it('asks for one option of each condition, in the order the table reads', () => {
    const { inputSchema } = compiled(contest)
    expect(inputSchema.required).toEqual(['level', 'place'])
    expect(inputSchema['x-qualy-order']).toEqual(['level', 'place'])
    expect(inputSchema.properties['level']).toMatchObject({
      title: '竞赛级别',
      enum: ['national', 'provincial'],
      'x-qualy-enumLabels': { national: '国家级', provincial: '省级' },
    })
  })

  it('gives the amount of the cell two conditions pick', () => {
    const table = frozen(contest)
    expect(amount(table, { level: 'national', place: 'second' })).toBe('6.5')
    expect(amount(table, { level: 'provincial', place: 'first' })).toBe('5')
    expect(amount(table, { level: 'provincial', place: 'third' })).toBe('0')
  })

  it('gives the amount of the row one condition picks, deductions among them', () => {
    const table = frozen(posts)
    expect(amount(table, { post: 'lead' })).toBe('1.5')
    expect(amount(table, { post: 'member' })).toBe('-0.5')
  })

  it('is the same arithmetic however it is worded or ordered, and another with another amount', () => {
    const reworded: ScoreTable = {
      axes: [
        {
          ...contest.axes[0]!,
          title: '级别',
          options: [option('provincial', '省部级'), option('national', '国家级')],
        },
        contest.axes[1]!,
      ],
      amounts: [contest.amounts[1]!, contest.amounts[0]!],
    }
    const was = compiled(contest)
    const now = compiled(reworded)
    expect(now.contractHash).toBe(was.contractHash)
    expect(now.config).toEqual(was.config)

    const raised = compiled({ ...contest, amounts: [['9', '6.5', '4'], contest.amounts[1]!] })
    expect(raised.contractHash).toBe(was.contractHash)
    expect(raised.config).not.toEqual(was.config)
  })

  it('may use words an object keeps for itself', () => {
    const table: ScoreTable = {
      axes: [
        {
          key: 'kind',
          title: '类别',
          options: [option('constructor', '甲'), option('b', '乙')],
        },
      ],
      amounts: [['1'], ['2']],
    }
    expect(amount(frozen(table), { kind: 'constructor' })).toBe('1')
    expect(amount(frozen(table), { kind: 'toString' })).toBe(
      'ASSESSMENT_CALCULATOR_EVALUATION_ERROR',
    )
  })
})

describe('a table that is not finished', () => {
  const codes = (table: ScoreTable) => tableIssues(table).map((one) => one.code)
  const relabelled = (label: string): ScoreTable => ({
    ...posts,
    axes: [{ ...posts.axes[0]!, options: [option('lead', '负责人'), option('member', label)] }],
  })

  it('says what is missing and where', () => {
    const blank: ScoreTable = {
      axes: [
        { key: 'a', title: ' ', options: [option('one', '甲'), option('two', '')] },
        { key: 'b', title: '等级', options: [option('one', '一')] },
      ],
      amounts: [[''], ['x']],
    }
    expect(tableIssues(blank)).toEqual([
      { code: 'axis-unnamed', axis: 0 },
      { code: 'option-unnamed', axis: 0, option: 1 },
      { code: 'amount-missing', row: 0, column: 0 },
      { code: 'amount-invalid', row: 1, column: 0 },
    ])
    expect(accepted(blank)).toBe(false)
  })

  it('does not take two names for one thing, or one name for two', () => {
    expect(codes(relabelled(' 负责人 '))).toEqual(['option-repeated'])
    expect(
      codes({
        ...contest,
        axes: [contest.axes[0]!, { ...contest.axes[1]!, title: '竞赛级别 ' }],
      }),
    ).toEqual(['axis-repeated'])
    expect(codes(relabelled('名'.repeat(101)))).toEqual(['words-too-long'])
  })

  it('holds an amount to what a score may be', () => {
    for (const cell of ['1.23456', '100000000', '03', '1e3', '１', '1.2.', '+1', '- 1']) {
      expect(codes({ ...posts, amounts: [[cell], ['1']] }), cell).toEqual(['amount-invalid'])
    }
    expect(codes({ ...posts, amounts: [['-99999999.9999'], ['0']] })).toEqual([])
  })

  it('takes the beginning of an amount for one still to be finished', () => {
    for (const cell of ['', ' ', '-', '0.', '-0.', '12.', '.', '-.']) {
      expect(codes({ ...posts, amounts: [[cell], ['1']] }), cell).toEqual(['amount-missing'])
    }
  })

  it('ends where a table stops being one anybody reads', () => {
    const wide = (rows: number, columns: number): ScoreTable => ({
      axes: [
        {
          key: 'a',
          title: '甲',
          options: Array.from({ length: rows }, (_, at) => option(`r${at}`, `r${at}`)),
        },
        {
          key: 'b',
          title: '乙',
          options: Array.from({ length: columns }, (_, at) => option(`c${at}`, `c${at}`)),
        },
      ],
      amounts: Array.from({ length: rows }, () => Array.from({ length: columns }, () => '1')),
    })
    expect(accepted(wide(TABLE_ROWS_MOST, TABLE_COLUMNS_MOST))).toBe(true)
    expect(codes(wide(TABLE_ROWS_MOST + 1, 1))).toEqual(['options-too-many'])
    expect(codes(wide(1, TABLE_COLUMNS_MOST + 1))).toEqual(['options-too-many'])
  })

  it('refuses what no hand could have left behind', () => {
    const misshapen: readonly ScoreTable[] = [
      { axes: [], amounts: [] },
      { ...contest, amounts: [contest.amounts[0]!] },
      { ...contest, amounts: [['1'], ['2']] },
      { axes: [contest.axes[0]!, { ...contest.axes[1]!, key: 'level' }], amounts: contest.amounts },
      { axes: [{ ...posts.axes[0]!, key: '__proto__' }], amounts: posts.amounts },
      {
        axes: [{ ...posts.axes[0]!, options: [option('a', '甲'), option('a', '乙')] }],
        amounts: posts.amounts,
      },
      {
        axes: [{ ...posts.axes[0]!, options: [option('A b', '甲'), option('a', '乙')] }],
        amounts: posts.amounts,
      },
    ]
    for (const table of misshapen) {
      expect(codes(table)).toEqual(['shape'])
      expect(accepted(table)).toBe(false)
    }
    for (const other of [null, 'x', { value: '3' }, { axes: [{}], amounts: [] }]) {
      expect(tableOf(other)).toBeNull()
      expect(accepted(other)).toBe(false)
    }
    expect(tableOf(JSON.parse(JSON.stringify(contest)))).toEqual(contest)
  })
})

describe('a stored table', () => {
  const verdict = (from: FrozenCalculatorContract) =>
    Effect.runSync(
      Effect.result(bound.verify(from, host)).pipe(
        Effect.map((one) => (one._tag === 'Success' ? 'sound' : one.failure.kind)),
      ),
    )

  it('is shown to answer its whole contract before anybody is scored by it', () => {
    expect(verdict(frozen(contest))).toBe('sound')
    const torn = frozen(contest)
    const damaged: readonly unknown[] = [
      { by: ['level', 'place'], amounts: { national: { first: '8' } } },
      { by: ['level'], amounts: { national: '8', provincial: '5' } },
      { by: ['level', 'place', 'more'], amounts: {} },
      { by: ['level', 'place'] },
      null,
    ]
    for (const config of damaged) {
      expect(verdict({ ...torn, config })).toBe('integrity')
      expect(amount({ ...torn, config }, { level: 'national', place: 'first' })).toBe(
        'ASSESSMENT_CALCULATOR_RUNTIME_ERROR',
      )
    }
  })
})
