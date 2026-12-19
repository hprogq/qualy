import { randomUUID } from 'node:crypto'
import { inspect } from 'node:util'
import { Effect, Exit, Layer, Redacted, Schema } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import type { Orm } from '@qualy/plugin-database/server'
import { entities } from '../src/db/entities.ts'
import { profileByCode, type ProviderCode } from '../src/profiles.ts'
import { LlmConfig, type LlmSettings, type ProviderAccess } from '../src/server/config.ts'
import { db } from '../src/server/db.ts'
import {
  Llm,
  serviceLayer,
  sweepAbandoned,
  type GenerateObjectRequest,
} from '../src/server/service.ts'
import { scriptedProvider, type ProviderReply } from '../src/testkit/index.ts'

// The gateway against a provider that answers from a script.
//
// Everything between the service and the wire is real: the request the
// compat client writes, the usage it reads back, the decoder that rejects an
// answer, and the ledger rows each outcome leaves. What these suites pin is
// that every call is accounted for - including the ones that never come back
// and the ones whose answer was billed and unusable - and that nothing leaves
// the process for a tenant, a data class or a deployment that may not send it.

const Item = Schema.Struct({
  title: Schema.String,
  category: Schema.Literals(['moral', 'academic', 'sports']),
})

const reply = (value: unknown, usage = { prompt: 1000, completion: 200 }): ProviderReply => ({
  content: JSON.stringify(value),
  usage,
})

const access: ProviderAccess = {
  apiUrl: 'https://provider.test/v1',
  apiKey: Redacted.make('sk-test'),
}

const settings = (overrides: Partial<LlmSettings> = {}): LlmSettings => ({
  environment: 'development',
  defaultProfile: profileByCode('bailian/qwen4-max')!,
  purposeProfiles: new Map(),
  providers: new Map<ProviderCode, ProviderAccess>([
    ['bailian', access],
    ['tokenhub', access],
    ['openai', access],
  ]),
  budgets: { callMicros: 2_000_000n, tenantMicros: 100_000_000n, tenantWindowDays: 30 },
  concurrency: 4,
  timeoutMs: 30_000,
  ...overrides,
})

const enable = (tenantId: string, generation = 1) =>
  db.query((k) =>
    k
      .insertInto('LlmTenantSwitch')
      .values({ tenantId, enabled: true, generation, termsVersion: 'test-1' })
      .execute(),
  )

const ledger = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('LlmCall')
      .selectAll()
      .where('tenantId', '=', tenantId)
      .orderBy('createdAt')
      .execute(),
  )

const ask = (
  tenantId: string,
  extra: Partial<GenerateObjectRequest<unknown, Record<string, unknown>, never>> = {},
) =>
  Effect.flatMap(Llm, (llm) =>
    llm.generateObject({
      tenantId,
      purpose: 'test.item',
      dataClass: 'synthetic',
      schema: Item,
      objectName: 'item',
      prompt: '（2）参加献血活动，凭献血证期末加 1 分。',
      maxOutputTokens: 2000,
      ...extra,
    }),
  )

describe.skipIf(!postgresAvailable)('model gateway', () => {
  let context: TestContext
  beforeAll(async () => {
    context = await createTestContext('llm-gateway')
  })
  afterAll(async () => {
    await context?.dispose()
  })

  const run = <A, E>(
    replies: readonly ProviderReply[],
    effect: Effect.Effect<A, E, Llm | LlmConfig | Orm>,
    overrides: Partial<LlmSettings> = {},
  ) => {
    const provider = scriptedProvider(replies)
    const layer = serviceLayer.pipe(
      Layer.provide(provider.layer),
      Layer.provideMerge(Layer.succeed(LlmConfig, settings(overrides))),
      Layer.provideMerge(databaseFor(context.url, { entities: [...entities] })),
    )
    return Effect.runPromiseExit(Effect.provide(effect, layer)).then((exit) => ({ exit, provider }))
  }

  const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
    if (Exit.isSuccess(exit)) return exit.value
    throw new Error(`expected success, got ${inspect(exit.cause, { depth: 8 })}`)
  }

  it('refuses a tenant that has not turned models on, and sends nothing', async () => {
    const tenantId = randomUUID()
    const { exit, provider } = await run(
      [],
      Effect.zip(ask(tenantId).pipe(Effect.flip), ledger(tenantId)),
    )
    const [error, rows] = ok(exit)
    expect(error).toMatchObject({ _tag: 'LLM_REFUSED', reason: 'tenant-disabled' })
    expect(rows).toEqual([])
    expect(provider.requests).toEqual([])
  })

  it('answers with the decoded object and writes down what it cost', async () => {
    const tenantId = randomUUID()
    const { exit, provider } = await run(
      [reply({ title: '献血', category: 'moral' }, { prompt: 1000, completion: 200 })],
      Effect.gen(function* () {
        yield* enable(tenantId, 3)
        const result = yield* ask(tenantId)
        return { result, rows: yield* ledger(tenantId) }
      }),
    )
    const { result, rows } = ok(exit)
    expect(result.value).toEqual({ title: '献血', category: 'moral' })
    expect(result.generation).toBe(3)
    expect(result.profile).toBe('bailian/qwen4-max')
    // 1000 input at 10 yuan/M and 200 output at 30 yuan/M
    expect(result.costMicros).toBe(16_000n)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      status: 'succeeded',
      usageKnown: true,
      inputTokens: 1000,
      outputTokens: 200,
      purpose: 'test.item',
      dataClass: 'synthetic',
    })
    expect(String(rows[0]!.costMicros)).toBe('16000')

    const body = provider.requests[0]!.body as any
    expect(provider.requests[0]!.url).toBe('https://provider.test/v1/chat/completions')
    expect(body.model).toBe('qwen4-max')
    // the profile's own switch, so the model does not spend the call thinking
    expect(body.enable_thinking).toBe(false)
    expect(body.max_tokens).toBe(2000)
    expect(body.response_format).toMatchObject({
      type: 'json_schema',
      json_schema: { strict: true },
    })
  })

  it('charges an answer that fails the schema, and keeps the answer out of the error', async () => {
    const tenantId = randomUUID()
    const { exit } = await run(
      [
        reply(
          { title: 'secret-answer-text', category: 'volunteer' },
          { prompt: 800, completion: 100 },
        ),
      ],
      Effect.gen(function* () {
        yield* enable(tenantId)
        const error = yield* Effect.flip(ask(tenantId))
        return { error, rows: yield* ledger(tenantId) }
      }),
    )
    const { error, rows } = ok(exit)
    expect(error).toMatchObject({ _tag: 'LLM_OUTPUT_INVALID' })
    const issue = (error as { issue: string }).issue
    expect(issue).toContain('category')
    expect(issue).not.toContain('secret-answer-text')
    expect(rows[0]).toMatchObject({ status: 'invalid_output', usageKnown: true, outputTokens: 100 })
    expect(BigInt(String(rows[0]!.costMicros))).toBeGreaterThan(0n)
  })

  it('charges an answer that came without usage at its reservation', async () => {
    const tenantId = randomUUID()
    const { exit } = await run(
      [{ content: JSON.stringify({ title: 'x', category: 'moral' }) }],
      Effect.gen(function* () {
        yield* enable(tenantId)
        yield* ask(tenantId)
        return yield* ledger(tenantId)
      }),
    )
    const [row] = ok(exit)
    expect(row).toMatchObject({ status: 'succeeded', usageKnown: false })
    expect(String(row!.costMicros)).toBe(String(row!.reservedCostMicros))
  })

  it('files a provider that refused or throttled as failed and free', async () => {
    const tenantId = randomUUID()
    const { exit } = await run(
      [{ status: 429 }, { status: 401 }],
      Effect.gen(function* () {
        yield* enable(tenantId)
        const throttled = yield* Effect.flip(ask(tenantId))
        const rejected = yield* Effect.flip(ask(tenantId))
        return { throttled, rejected, rows: yield* ledger(tenantId) }
      }),
    )
    const { throttled, rejected, rows } = ok(exit)
    expect(throttled).toMatchObject({ _tag: 'LLM_PROVIDER_FAILED', kind: 'rate-limited' })
    expect(rejected).toMatchObject({ _tag: 'LLM_PROVIDER_FAILED', kind: 'rejected' })
    expect(rows.map((row) => [row.status, String(row.costMicros)])).toEqual([
      ['failed', '0'],
      ['failed', '0'],
    ])
  })

  it('charges a broken connection at its reservation, usage unknown', async () => {
    const tenantId = randomUUID()
    const { exit } = await run(
      [{ transportFailure: true }],
      Effect.gen(function* () {
        yield* enable(tenantId)
        const error = yield* Effect.flip(ask(tenantId))
        return { error, rows: yield* ledger(tenantId) }
      }),
    )
    const { error, rows } = ok(exit)
    expect(error).toMatchObject({ kind: 'unreachable' })
    expect(rows[0]).toMatchObject({ status: 'unknown', usageKnown: false, errorCode: 'transport' })
    expect(String(rows[0]!.costMicros)).toBe(String(rows[0]!.reservedCostMicros))
  })

  it('refuses before sending what a call, a run or the tenant may not afford', async () => {
    const tenantId = randomUUID()
    const { exit, provider } = await run(
      [reply({ title: 'a', category: 'moral' }), reply({ title: 'b', category: 'moral' })],
      Effect.gen(function* () {
        yield* enable(tenantId)
        // 16384 output tokens at 30 yuan/M reserve about 0.49 yuan
        const tooLong = yield* Effect.flip(ask(tenantId, { maxOutputTokens: 16384 }))
        // one call reserves about 0.10 yuan and settles at 0.016; the run
        // then holds the settled cost, and a second reservation no longer fits
        const run = { ref: 'run-1', budgetMicros: 110_000n }
        yield* ask(tenantId, { run })
        const overRun = yield* Effect.flip(ask(tenantId, { run }))
        return { tooLong, overRun }
      }),
      { budgets: { callMicros: 300_000n, tenantMicros: 100_000_000n, tenantWindowDays: 30 } },
    )
    const { tooLong, overRun } = ok(exit)
    expect(tooLong).toMatchObject({ reason: 'call-budget' })
    expect(overRun).toMatchObject({ reason: 'run-budget' })
    expect(provider.used).toBe(1)
  })

  it('lets exactly as many concurrent calls through as the tenant budget holds', async () => {
    const tenantId = randomUUID()
    const replies = Array.from({ length: 10 }, () => reply({ title: 'x', category: 'moral' }))
    // each call reserves about 0.07 yuan (2000 output at 30/M plus input);
    // the window allows three of them while all ten are still out
    const { exit } = await run(
      replies,
      Effect.gen(function* () {
        yield* enable(tenantId)
        const outcomes = yield* Effect.forEach(
          Array.from({ length: 10 }, () => ask(tenantId).pipe(Effect.result)),
          (effect) => effect,
          { concurrency: 'unbounded' },
        )
        return { outcomes, rows: yield* ledger(tenantId) }
      }),
      {
        budgets: { callMicros: 2_000_000n, tenantMicros: 230_000n, tenantWindowDays: 30 },
      },
    )
    const { outcomes, rows } = ok(exit)
    const refused = outcomes.filter((outcome) => outcome._tag === 'Failure')
    expect(rows.length + refused.length).toBe(10)
    for (const outcome of refused) {
      expect((outcome as { failure: unknown }).failure).toMatchObject({ reason: 'tenant-budget' })
    }
    const reserved = rows.reduce((sum, row) => sum + BigInt(String(row.reservedCostMicros)), 0n)
    expect(reserved).toBeLessThanOrEqual(230_000n)
    expect(rows.length).toBeGreaterThan(0)
  })

  it('sends no personal data and no image to a model that may not have them', async () => {
    const tenantId = randomUUID()
    const { exit, provider } = await run(
      [],
      Effect.gen(function* () {
        yield* enable(tenantId)
        const personal = yield* Effect.flip(ask(tenantId, { dataClass: 'personal' }))
        const image = yield* Effect.flip(
          ask(tenantId, {
            purpose: 'test.text-only',
            prompt: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: 'read this' },
                  { type: 'file', mediaType: 'image/png', data: new Uint8Array([0x89, 0x50]) },
                ],
              },
            ],
          }),
        )
        return { personal, image }
      }),
      { purposeProfiles: new Map([['test.text-only', profileByCode('tokenhub/hy4-flash')!]]) },
    )
    const { personal, image } = ok(exit)
    expect(personal).toMatchObject({ reason: 'not-permitted' })
    expect(image).toMatchObject({ reason: 'not-permitted' })
    expect(provider.requests).toEqual([])
  })

  it('treats a purpose as unconfigured where its provider has no key or the model is not cleared', async () => {
    const tenantId = randomUUID()
    const { exit } = await run(
      [],
      Effect.gen(function* () {
        yield* enable(tenantId)
        const missingKey = yield* Effect.flip(ask(tenantId))
        return missingKey
      }),
      { providers: new Map([['bailian', { refusal: 'QUALY_LLM_BAILIAN_API_KEY is not set' }]]) },
    )
    expect(ok(exit)).toMatchObject({ reason: 'unconfigured' })

    const production = await run(
      [],
      Effect.gen(function* () {
        const productionTenant = randomUUID()
        yield* enable(productionTenant)
        const llm = yield* Llm
        return {
          refused: yield* Effect.flip(ask(productionTenant)),
          availability: yield* llm.availability({
            tenantId: productionTenant,
            purpose: 'test.item',
            dataClass: 'synthetic',
          }),
        }
      }),
      { environment: 'production' },
    )
    // no profile has reviewed data-processing terms yet
    expect(ok(production.exit)).toEqual({
      refused: expect.objectContaining({ reason: 'unconfigured' }),
      availability: { state: 'unconfigured' },
    })
  })

  it('writes off a call left reserved by a process that stopped', async () => {
    const tenantId = randomUUID()
    const { exit } = await run(
      [],
      Effect.gen(function* () {
        yield* db.query((k) =>
          k
            .insertInto('LlmCall')
            .values({
              tenantId,
              purpose: 'test.item',
              dataClass: 'synthetic',
              profile: 'bailian/qwen4-max',
              reservedCostMicros: 70_000n,
              createdAt: new Date(Date.now() - 3_600_000),
            })
            .execute(),
        )
        const written = yield* sweepAbandoned()
        return { written, rows: yield* ledger(tenantId) }
      }),
    )
    const { written, rows } = ok(exit)
    expect(written).toBeGreaterThanOrEqual(1)
    expect(rows[0]).toMatchObject({ status: 'unknown', errorCode: 'abandoned', usageKnown: false })
    expect(String(rows[0]!.costMicros)).toBe('70000')
  })

  it('reports availability without making a call', async () => {
    const tenantId = randomUUID()
    const { exit } = await run(
      [],
      Effect.gen(function* () {
        const llm = yield* Llm
        const before = yield* llm.availability({
          tenantId,
          purpose: 'test.item',
          dataClass: 'synthetic',
        })
        yield* enable(tenantId, 5)
        const after = yield* llm.availability({
          tenantId,
          purpose: 'test.item',
          dataClass: 'synthetic',
        })
        return { before, after }
      }),
    )
    expect(ok(exit)).toEqual({
      before: { state: 'tenant-disabled' },
      after: { state: 'ready', profile: 'bailian/qwen4-max', generation: 5, images: true },
    })
  })
})
