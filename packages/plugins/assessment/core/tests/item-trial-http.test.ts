import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { probeTest } from './support/catalogs.ts'
import { serveAssessment, signIn } from './support/http.ts'
import { ok, run, runningBatch, seed } from './support/round.ts'

// A question tried out while it is being composed: the records are made up,
// the arithmetic is the round's own, and nothing about it is kept.

interface Tried {
  readonly issues: readonly { readonly field: string; readonly reason: string }[]
  readonly recognition: Readonly<Record<string, unknown>>
  readonly unresolved: readonly { readonly handle: string; readonly reason: string }[]
  readonly amount: string | null
  readonly counted: string | null
  readonly refusal: string | null
  readonly failed: boolean
}

let db: Awaited<ReturnType<typeof createTestContext>>
let web: ReturnType<typeof serveAssessment>
let fixture: { batchId: string; itemId: string }

/** the probing rule: a level the filing pre-fills, an ordinal only a reviewer knows */
const scoring = (aggregator = 'sum@1') => ({
  version: 2,
  calculator: { ref: probeTest.ref, config: {} },
  aggregator: { ref: aggregator, config: {} },
  recognitions: [
    { handle: 'level', label: '认定级别', defaultFromFieldId: 'claimed-level', refinement: null },
    { handle: 'ordinal', label: '认定序位', defaultFromFieldId: null, refinement: null },
  ],
  bindings: {
    level: { kind: 'recognition', handle: 'level' },
    ordinal: { kind: 'recognition', handle: 'ordinal' },
  },
})
const composed = (scoringConfig: unknown, formConfig: unknown = {}) => ({
  itemType: 'evidence',
  config: {
    entryChannels: ['participant'],
    formConfig,
    scoringConfig,
    // still without a single step, as a question being composed is
    reviewPolicy: { normal: { stages: [] }, escalation: { stages: [] } },
  },
})
const record = (level: string | null, recognition: Record<string, unknown> = {}) => ({
  payload: level === null ? {} : { 'claimed-level-slot': level },
  recognition,
})

describe.runIf(postgresAvailable)('a composition tried on made-up records', () => {
  beforeAll(async () => {
    db = await createTestContext('assessment-item-trial')
    fixture = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-trial')
          const g = yield* runningBatch(f)
          yield* signIn(f.t, { composer: f.admin, participant: f.s1 })
          return { batchId: g.batch.id, itemId: g.item.id }
        }),
      ),
    )
    web = serveAssessment(db.url, 'item-trial')
  }, 120_000)

  afterAll(async () => {
    await web?.dispose()
    await db?.dispose()
  })

  const tryOut = async (
    composition: ReturnType<typeof composed> & { itemId?: string },
    records: readonly unknown[],
    token = 'composer',
  ) => {
    const answer = await web.ask(token, `/assessment/batches/${fixture.batchId}/item-trials`, {
      ...composition,
      records,
    })
    return {
      status: answer.status,
      code: answer.body['_tag'],
      issues: answer.body['issues'] as readonly { path: string; reason: string }[],
      records: answer.body['records'] as readonly Tried[],
      total: answer.body['total'] as string | null,
    }
  }

  it('scores each record from its filing and what was determined by hand, and adds them up', async () => {
    const tried = await tryOut(composed(scoring()), [
      record('national', { ordinal: 1 }),
      record('national', { level: 'provincial', ordinal: 2 }),
    ])
    expect(tried.issues).toEqual([])
    // the level was filed; a determination given by hand wins over the filing
    expect(tried.records.map((one) => one.recognition)).toEqual([
      { level: 'national', ordinal: 1 },
      { level: 'provincial', ordinal: 2 },
    ])
    expect(tried.records.map((one) => [one.amount, one.counted])).toEqual([
      ['10.00', '10.00'],
      ['4.00', '4.00'],
    ])
    expect(tried.total).toBe('14.00')
  })

  it('says which record a rule leaves out, the way the account would', async () => {
    const tried = await tryOut(composed(scoring('max@1')), [
      record('provincial', { ordinal: 1 }),
      record('national', { ordinal: 1 }),
    ])
    expect(tried.records.map((one) => [one.amount, one.counted])).toEqual([
      ['4.00', '0.00'],
      ['10.00', '10.00'],
    ])
    expect(tried.total).toBe('10.00')
  })

  it('names what is still undetermined by the handle it was composed under', async () => {
    const tried = await tryOut(composed(scoring()), [
      record('national'),
      // the pre-filled level was cleared by hand
      record('national', { level: null, ordinal: 1 }),
      record('national', { ordinal: 1 }),
    ])
    expect(tried.records.map((one) => one.unresolved)).toEqual([
      [{ handle: 'ordinal', reason: 'missing' }],
      [{ handle: 'level', reason: 'missing' }],
      [],
    ])
    expect(tried.records.map((one) => one.amount)).toEqual([null, null, '10.00'])
    expect(tried.total).toBe('10.00')
  })

  it('passes on a refusal in the words of the rule, and a rule that broke down as that', async () => {
    const tried = await tryOut(composed(scoring()), [
      record('national', { ordinal: 7 }),
      record('national', { ordinal: 9 }),
    ])
    expect(tried.records.map((one) => [one.amount, one.refusal, one.failed])).toEqual([
      [null, 'only the first 5 are recognised', false],
      [null, null, true],
    ])
    expect(tried.total).toBeNull()

    const outage = await tryOut(composed(scoring()), [record('national', { ordinal: 8 })])
    expect([outage.status, outage.code]).toEqual([503, 'ASSESSMENT_SCORING_UNAVAILABLE'])
  })

  it('reads the amount off a score table, by what was filed and what was determined', async () => {
    const table = {
      axes: [
        {
          key: 'level',
          title: '竞赛级别',
          options: [
            { value: 'national', label: '国家级' },
            { value: 'provincial', label: '省级' },
          ],
        },
        {
          key: 'place',
          title: '获奖等级',
          options: [
            { value: 'first', label: '一等奖' },
            { value: 'second', label: '二等奖' },
          ],
        },
      ],
      amounts: [
        ['8', '6'],
        ['5', '-1.5'],
      ],
    }
    const scored = (calculator: unknown) => ({
      version: 2,
      calculator,
      aggregator: { ref: 'max@1', config: {} },
      recognitions: [
        { handle: 'l', label: '级别', defaultFromFieldId: 'claimed-level', refinement: null },
        { handle: 'p', label: '等级', defaultFromFieldId: null, refinement: null },
      ],
      bindings: {
        level: { kind: 'recognition', handle: 'l' },
        place: { kind: 'recognition', handle: 'p' },
      },
    })
    const tried = await tryOut(composed(scored({ ref: 'lookup@1', config: table })), [
      record('national', { p: 'second' }),
      record('provincial', { p: 'second' }),
      record('national'),
    ])
    expect(tried.issues).toEqual([])
    expect(tried.records.map((one) => [one.amount, one.counted])).toEqual([
      ['6.00', '6.00'],
      ['-1.50', '0.00'],
      [null, null],
    ])
    expect(tried.total).toBe('6.00')

    const unfinished = await tryOut(
      composed(
        scored({
          ref: 'lookup@1',
          config: {
            ...table,
            amounts: [
              ['8', ''],
              ['5', '1'],
            ],
          },
        }),
      ),
      [record('national', { p: 'first' })],
    )
    expect(unfinished.records).toEqual([])
    expect(unfinished.issues).toContainEqual({
      path: 'scoringConfig.calculator.config',
      reason: 'calculator-config-invalid',
    })
  })

  it('tells what the form would send back, and works the score out all the same', async () => {
    const tried = await tryOut(composed(scoring(), { required: ['proof'] }), [
      record('national', { ordinal: 1 }),
    ])
    expect(tried.records[0]).toMatchObject({
      issues: [{ field: 'proof', reason: 'required' }],
      amount: '10.00',
    })
  })

  it('answers with what a question granted to everybody pays', async () => {
    const granted = {
      itemType: 'constant',
      config: {
        entryChannels: [],
        formConfig: {},
        scoringConfig: {
          calculator: { ref: 'fixed@1', config: { value: '60.00' } },
          aggregator: { ref: 'sum@1', config: {} },
        },
        reviewPolicy: { normal: { stages: [] }, escalation: { stages: [] } },
      },
    }
    const tried = await tryOut(granted, [])
    expect(tried.issues).toEqual([])
    expect(tried.records.map((one) => [one.amount, one.counted])).toEqual([['60.00', '60.00']])
    expect(tried.total).toBe('60.00')
  })

  it('tries nothing on a composition that has no score yet, and says why', async () => {
    const unfinished = await tryOut(
      composed({
        calculator: { ref: 'fixed@1', config: {} },
        aggregator: { ref: 'sum@1', config: {} },
      }),
      [record(null)],
    )
    expect(unfinished.records).toEqual([])
    expect(unfinished.total).toBeNull()
    expect(unfinished.issues.map((one) => one.path)).toContain('scoringConfig.calculator.config')
    // nobody on the route is no reason not to try
    expect(unfinished.issues.some((one) => one.path.startsWith('reviewPolicy'))).toBe(false)
  })

  it('is for whoever composes the round, takes a glanceful of records, and keeps none', async () => {
    const refused = await tryOut(composed(scoring()), [record('national')], 'participant')
    expect([refused.status, refused.code]).toEqual([403, 'ACCESS_DENIED'])
    const many = await tryOut(
      composed(scoring()),
      Array.from({ length: 11 }, () => record('national', { ordinal: 1 })),
    )
    expect(many.status).toBe(400)

    const kept = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const rows = yield* runSql(sql`
            select (select count(*) from entries)::int as entries,
                   (select count(*) from assessment_items)::int as items`)
          return rows.rows[0]
        }),
      ),
    )
    expect(kept).toEqual({ entries: 0, items: 1 })
  })
})
