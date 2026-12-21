import { randomUUID } from 'node:crypto'
import { inspect } from 'node:util'
import { Cause, Deferred, Effect, Exit, Fiber, Layer, Redacted, Ref, Schema } from 'effect'
import { Prompt } from 'effect/ai'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import { transaction, type Orm } from '@qualy/plugin-database/server'
import { entities } from '../src/db/entities.ts'
import { profileByCode, type ProviderCode } from '../src/profiles.ts'
import { LlmConfig, type LlmSettings, type ProviderAccess } from '../src/server/config.ts'
import { inspectPrompt, reservationMicros, schemaBytes } from '../src/server/cost.ts'
import { db, writeOffAbandoned } from '../src/server/db.ts'
import {
  Llm,
  ledgerCutoff,
  purgeExpired,
  serviceLayer,
  sweepAbandoned,
  type GenerateObjectRequest,
} from '../src/server/service.ts'
import { LlmPurposeCatalog, type RegisteredPurpose } from '../src/plugin.ts'
import { discloseFor } from '../src/server/disclosure.ts'
import { literal } from '@qualy/text'
import { scriptedProvider, type ProviderReply, type ScriptOptions } from '../src/testkit/index.ts'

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

const PROMPT = '（2）参加献血活动，凭献血证期末加 1 分。'

const reply = (value: unknown, usage = { prompt: 1000, completion: 200 }): ProviderReply => ({
  content: JSON.stringify(value),
  usage,
})

const answer = () => reply({ title: '献血', category: 'moral' })

const access: ProviderAccess = {
  apiUrl: 'https://provider.test/v1',
  apiKey: Redacted.make('sk-test'),
}

const purpose = (code: string, dataClass: RegisteredPurpose['dataClass']): RegisteredPurpose => ({
  code,
  dataClass,
  owner: 'test',
  label: literal(code),
  description: literal(code),
})

// declared directly rather than compiled, so one may name personal data and
// show that the gateway refuses it on its own
const catalog: readonly RegisteredPurpose[] = [
  purpose('test.item', 'synthetic'),
  purpose('test.text-only', 'synthetic'),
  purpose('test.personal', 'personal'),
]

const settings = (overrides: Partial<LlmSettings> = {}): LlmSettings => ({
  environment: 'development',
  operator: undefined,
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
  queueTimeoutMs: 30_000,
  ...overrides,
})

/** what one default ask reserves, computed the way the gateway does */
const reservationOf = (maxOutputTokens = 2000) => {
  const profile = profileByCode('bailian/qwen4-max')!
  const inspected = inspectPrompt(Prompt.make(PROMPT), profile, schemaBytes(Item))
  if (!inspected.ok) throw new Error('the default prompt is sendable')
  return reservationMicros({ profile, inputTokens: inspected.inputTokens, maxOutputTokens })
}

/** turns models on for a tenant under what this deployment discloses, as a confirmation would */
const enable = (tenantId: string, generation = 1) =>
  Effect.gen(function* () {
    const { scopeDigest } = discloseFor(yield* LlmConfig, yield* LlmPurposeCatalog)
    yield* db.query((k) =>
      k
        .insertInto('LlmTenantSwitch')
        .values({ tenantId, enabled: true, generation, termsVersion: 'test-1', scopeDigest })
        .execute(),
    )
  })

/** turns the switch, moving its generation the way a real change does */
const turn = (tenantId: string, enabled: boolean) =>
  db.query((k) =>
    k
      .updateTable('LlmTenantSwitch')
      .set((eb) => ({ enabled, generation: eb('generation', '+', 1) }))
      .where('tenantId', '=', tenantId)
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
      generation: 1,
      schema: Item,
      objectName: 'item',
      prompt: PROMPT,
      maxOutputTokens: 2000,
      ...extra,
    }),
  )

/** a PNG header that says how big the picture is, which is all the gateway reads */
const png = (width: number, height: number) => {
  const bytes = new Uint8Array(33)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

const withImages = (...files: Prompt.FilePartEncoded[]) => [
  { role: 'user' as const, content: [{ type: 'text' as const, text: 'read this' }, ...files] },
]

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
    effect: Effect.Effect<A, E, Llm | LlmConfig | LlmPurposeCatalog | Orm>,
    overrides: Partial<LlmSettings> = {},
    script: ScriptOptions = {},
  ) => {
    const provider = scriptedProvider(replies, script)
    const layer = serviceLayer.pipe(
      Layer.provide(provider.layer),
      Layer.provideMerge(Layer.succeed(LlmConfig, settings(overrides))),
      Layer.provideMerge(Layer.succeed(LlmPurposeCatalog, catalog)),
      Layer.provideMerge(databaseFor(context.url, { entities: [...entities] })),
    )
    return Effect.runPromiseExit(Effect.provide(effect, layer)).then((exit) => ({ exit, provider }))
  }

  /** like run, for a test that needs the provider (to hold or count requests) while it runs */
  const runWith = <A, E>(
    replies: readonly ProviderReply[],
    effect: (
      provider: ReturnType<typeof scriptedProvider>,
    ) => Effect.Effect<A, E, Llm | LlmConfig | LlmPurposeCatalog | Orm>,
    overrides: Partial<LlmSettings> = {},
    script: ScriptOptions = {},
  ) => {
    const provider = scriptedProvider(replies, script)
    const layer = serviceLayer.pipe(
      Layer.provide(provider.layer),
      Layer.provideMerge(Layer.succeed(LlmConfig, settings(overrides))),
      Layer.provideMerge(Layer.succeed(LlmPurposeCatalog, catalog)),
      Layer.provideMerge(databaseFor(context.url, { entities: [...entities] })),
    )
    return Effect.runPromiseExit(Effect.provide(effect(provider), layer)).then((exit) => ({
      exit,
      provider,
    }))
  }

  const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
    if (Exit.isSuccess(exit)) return exit.value
    throw new Error(`expected success, got ${inspect(exit.cause, { depth: 8 })}`)
  }

  const died = <A, E>(exit: Exit.Exit<A, E>): string => {
    if (Exit.isSuccess(exit) || !Cause.hasDies(exit.cause)) {
      throw new Error(`expected a defect, got ${inspect(exit, { depth: 8 })}`)
    }
    return String(Cause.squash(exit.cause))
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
        const result = yield* ask(tenantId, { generation: 3 })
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
    expect(String(rows[0]!.reservedCostMicros)).toBe(String(reservationOf()))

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
    expect(rows[0]).toMatchObject({
      status: 'invalid_output',
      errorCode: 'output-schema-mismatch',
      usageKnown: true,
      outputTokens: 100,
    })
    expect(BigInt(String(rows[0]!.costMicros))).toBeGreaterThan(0n)
  })

  it.each([
    ['{"title":"unfinished private reply', 'output-malformed-json'],
    ['', 'output-empty'],
  ])('records only a category for unreadable output (%s)', async (content, code) => {
    const tenantId = randomUUID()
    const { exit } = await run(
      [{ content, usage: { prompt: 800, completion: 100 } }],
      Effect.gen(function* () {
        yield* enable(tenantId)
        const error = yield* Effect.flip(ask(tenantId))
        return { error, rows: yield* ledger(tenantId) }
      }),
    )
    const { error, rows } = ok(exit)
    expect(error).toMatchObject({ _tag: 'LLM_OUTPUT_INVALID' })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'invalid_output', errorCode: code })
    expect(inspect(rows)).not.toContain('unfinished private reply')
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

  describe('a call that fails is charged by what it can show', () => {
    // A failure is free only when it proves the provider generated nothing:
    // a request refused for what it was, or throttled. A 5xx proves only
    // that something failed, possibly after the model finished.
    const cases: readonly [string, ProviderReply, string, string, 'nothing' | 'reservation'][] = [
      ['500', { status: 500 }, 'provider-error', 'unknown', 'reservation'],
      ['502', { status: 502 }, 'provider-error', 'unknown', 'reservation'],
      ['503', { status: 503 }, 'provider-error', 'unknown', 'reservation'],
      ['504', { status: 504 }, 'provider-error', 'unknown', 'reservation'],
      ['401', { status: 401 }, 'rejected', 'failed', 'nothing'],
      ['429', { status: 429 }, 'rate-limited', 'failed', 'nothing'],
      ['a broken connection', { transportFailure: true }, 'unreachable', 'unknown', 'reservation'],
    ]
    for (const [label, scripted, kind, status, charged] of cases) {
      it(`files ${label} as ${status}, charged ${charged === 'nothing' ? 'nothing' : 'its reservation'}`, async () => {
        const tenantId = randomUUID()
        const { exit } = await run(
          [scripted],
          Effect.gen(function* () {
            yield* enable(tenantId)
            const error = yield* Effect.flip(ask(tenantId))
            return { error, rows: yield* ledger(tenantId) }
          }),
        )
        const { error, rows } = ok(exit)
        expect(error).toMatchObject({ _tag: 'LLM_PROVIDER_FAILED', kind })
        expect(rows).toHaveLength(1)
        expect(rows[0]).toMatchObject({ status, usageKnown: false })
        expect(String(rows[0]!.costMicros)).toBe(
          charged === 'nothing' ? '0' : String(rows[0]!.reservedCostMicros),
        )
      })
    }

    it('files a call that ran out of time as unknown, charged its reservation', async () => {
      const tenantId = randomUUID()
      const { exit } = await run(
        [answer()],
        Effect.gen(function* () {
          yield* enable(tenantId)
          const error = yield* Effect.flip(ask(tenantId))
          return { error, rows: yield* ledger(tenantId) }
        }),
        { timeoutMs: 100 },
        { hold: () => Effect.never },
      )
      const { error, rows } = ok(exit)
      expect(error).toMatchObject({ kind: 'unreachable' })
      expect(rows[0]).toMatchObject({ status: 'unknown', errorCode: 'timeout', usageKnown: false })
      expect(String(rows[0]!.costMicros)).toBe(String(rows[0]!.reservedCostMicros))
    })
  })

  describe('the switch, while a call waits or is out', () => {
    it('does not send a queued call once the tenant turned models off', async () => {
      const tenantId = randomUUID()
      const release = Deferred.makeUnsafe<void>()
      const { exit, provider } = await runWith(
        [answer(), answer()],
        (provider) =>
          Effect.gen(function* () {
            yield* enable(tenantId)
            const first = yield* Effect.forkChild(ask(tenantId).pipe(Effect.flip))
            yield* provider.whenReceived(1)
            // the only place is taken; the second call waits for it
            const second = yield* Effect.forkChild(ask(tenantId).pipe(Effect.flip))
            yield* Effect.yieldNow
            yield* turn(tenantId, false)
            yield* Deferred.succeed(release, undefined)
            return {
              first: yield* Fiber.join(first),
              second: yield* Fiber.join(second),
              rows: yield* ledger(tenantId),
            }
          }),
        { concurrency: 1 },
        { hold: (index) => (index === 0 ? Deferred.await(release) : undefined) },
      )
      const { first, second, rows } = ok(exit)
      // the first was already out: answered, on record, and not handed over
      expect(first).toMatchObject({ _tag: 'LLM_RESULT_DISCARDED' })
      expect(second).toMatchObject({ _tag: 'LLM_REFUSED', reason: 'tenant-disabled' })
      expect(provider.requests).toHaveLength(1)
      expect(rows.map((row) => row.status)).toEqual(['succeeded'])
    })

    it('does not let a queued call cross the switch going off and on again', async () => {
      const tenantId = randomUUID()
      const release = Deferred.makeUnsafe<void>()
      const { exit, provider } = await runWith(
        [answer(), answer()],
        (provider) =>
          Effect.gen(function* () {
            yield* enable(tenantId)
            const first = yield* Effect.forkChild(ask(tenantId).pipe(Effect.flip))
            yield* provider.whenReceived(1)
            const second = yield* Effect.forkChild(ask(tenantId).pipe(Effect.flip))
            yield* Effect.yieldNow
            yield* turn(tenantId, false)
            yield* turn(tenantId, true)
            yield* Deferred.succeed(release, undefined)
            return { first: yield* Fiber.join(first), second: yield* Fiber.join(second) }
          }),
        { concurrency: 1 },
        { hold: (index) => (index === 0 ? Deferred.await(release) : undefined) },
      )
      const { first, second } = ok(exit)
      expect(first).toMatchObject({ _tag: 'LLM_RESULT_DISCARDED' })
      expect(second).toMatchObject({ _tag: 'LLM_REFUSED', reason: 'superseded' })
      expect(provider.requests).toHaveLength(1)
    })

    it('sends nothing while the switch is on under a notice that no longer describes the deployment', async () => {
      const tenantId = randomUUID()
      const { exit, provider } = await run(
        [],
        Effect.gen(function* () {
          yield* db.query((k) =>
            k
              .insertInto('LlmTenantSwitch')
              .values({
                tenantId,
                enabled: true,
                generation: 1,
                termsVersion: 'test-1',
                scopeDigest: '0'.repeat(64),
              })
              .execute(),
          )
          const llm = yield* Llm
          return {
            refused: yield* Effect.flip(ask(tenantId)),
            availability: yield* llm.availability({
              tenantId,
              purpose: 'test.item',
              dataClass: 'synthetic',
            }),
          }
        }),
      )
      expect(ok(exit)).toEqual({
        refused: expect.objectContaining({ reason: 'needs-confirmation' }),
        availability: { state: 'needs-confirmation' },
      })
      expect(provider.requests).toEqual([])
    })

    it('refuses a call made under an older generation than the switch has', async () => {
      const tenantId = randomUUID()
      const { exit, provider } = await run(
        [],
        Effect.gen(function* () {
          yield* enable(tenantId, 4)
          return yield* Effect.flip(ask(tenantId, { generation: 3 }))
        }),
      )
      expect(ok(exit)).toMatchObject({ reason: 'superseded' })
      expect(provider.requests).toEqual([])
    })

    it('turns a call away unsent when no place frees up in time', async () => {
      const tenantId = randomUUID()
      const release = Deferred.makeUnsafe<void>()
      const { exit, provider } = await runWith(
        [answer(), answer()],
        (provider) =>
          Effect.gen(function* () {
            yield* enable(tenantId)
            const first = yield* Effect.forkChild(ask(tenantId))
            yield* provider.whenReceived(1)
            const second = yield* Effect.flip(ask(tenantId))
            yield* Deferred.succeed(release, undefined)
            yield* Fiber.join(first)
            return { second, rows: yield* ledger(tenantId) }
          }),
        { concurrency: 1, queueTimeoutMs: 100 },
        { hold: (index) => (index === 0 ? Deferred.await(release) : undefined) },
      )
      const { second, rows } = ok(exit)
      expect(second).toMatchObject({ reason: 'busy' })
      expect(rows).toHaveLength(1)
      expect(provider.requests).toHaveLength(1)
    })
  })

  describe('settling against the ledger', () => {
    it('replaces a write-off made while the call was still out with what it cost', async () => {
      const tenantId = randomUUID()
      const release = Deferred.makeUnsafe<void>()
      const { exit } = await runWith(
        [answer()],
        (provider) =>
          Effect.gen(function* () {
            yield* enable(tenantId)
            const call = yield* Effect.forkChild(ask(tenantId))
            yield* provider.whenReceived(1)
            // a sweep that believed the call abandoned
            yield* writeOffAbandoned({
              reservedBefore: new Date(Date.now() + 60_000),
              now: new Date(),
            })
            yield* Deferred.succeed(release, undefined)
            return { result: yield* Fiber.join(call), rows: yield* ledger(tenantId) }
          }),
        {},
        { hold: () => Deferred.await(release) },
      )
      const { result, rows } = ok(exit)
      expect(result.costMicros).toBe(16_000n)
      expect(rows[0]).toMatchObject({ status: 'succeeded', usageKnown: true, errorCode: null })
      expect(String(rows[0]!.costMicros)).toBe('16000')
    })

    it('reports what the ledger charges when the call was settled by somebody else', async () => {
      const tenantId = randomUUID()
      const release = Deferred.makeUnsafe<void>()
      const { exit } = await runWith(
        [answer()],
        (provider) =>
          Effect.gen(function* () {
            yield* enable(tenantId)
            const call = yield* Effect.forkChild(ask(tenantId))
            yield* provider.whenReceived(1)
            yield* db.query((k) =>
              k
                .updateTable('LlmCall')
                .set({
                  status: 'unknown',
                  costMicros: 99_999n,
                  errorCode: 'other',
                  settledAt: new Date(),
                })
                .where('tenantId', '=', tenantId)
                .execute(),
            )
            yield* Deferred.succeed(release, undefined)
            return { result: yield* Fiber.join(call), rows: yield* ledger(tenantId) }
          }),
        {},
        { hold: () => Deferred.await(release) },
      )
      const { result, rows } = ok(exit)
      expect(result.costMicros).toBe(99_999n)
      expect(String(rows[0]!.costMicros)).toBe('99999')
    })
  })

  describe('budgets', () => {
    it('refuses before sending what a call, a run or the tenant may not afford', async () => {
      const tenantId = randomUUID()
      const runRef = `test-run:${randomUUID()}`
      const { exit, provider } = await run(
        [answer(), answer()],
        Effect.gen(function* () {
          yield* enable(tenantId)
          // 16384 output tokens at 30 yuan/M reserve about 0.49 yuan
          const tooLong = yield* Effect.flip(ask(tenantId, { maxOutputTokens: 16384 }))
          // one call reserves its estimate and settles at 0.016; the run then
          // holds the settled cost, and a second reservation no longer fits
          const budget = { ref: runRef, budgetMicros: reservationOf() + 10_000n }
          yield* ask(tenantId, { run: budget })
          const overRun = yield* Effect.flip(ask(tenantId, { run: budget }))
          return { tooLong, overRun }
        }),
        { budgets: { callMicros: 300_000n, tenantMicros: 100_000_000n, tenantWindowDays: 30 } },
      )
      const { tooLong, overRun } = ok(exit)
      expect(tooLong).toMatchObject({ reason: 'call-budget' })
      expect(overRun).toMatchObject({ reason: 'run-budget' })
      expect(provider.used).toBe(1)
    })

    it('reserves for every byte of text and the schema the request carries', () => {
      const profile = profileByCode('bailian/qwen4-max')!
      const short = inspectPrompt(Prompt.make('献血'), profile, schemaBytes(Item))
      const long = inspectPrompt(Prompt.make('献血'.repeat(1000)), profile, schemaBytes(Item))
      if (!short.ok || !long.ok) throw new Error('both are sendable')
      // three bytes a character in UTF-8
      expect(long.inputTokens - short.inputTokens).toBe(999 * 6)
      expect(schemaBytes(Item)).toBeGreaterThan(
        JSON.stringify(['moral', 'academic', 'sports']).length,
      )
    })

    it('charges what a call cost even past its reservation, and keeps it on record', async () => {
      const tenantId = randomUUID()
      const { exit } = await run(
        // the provider counts far more than any estimate of this prompt
        [reply({ title: 'x', category: 'moral' }, { prompt: 11_000, completion: 200 })],
        Effect.gen(function* () {
          yield* enable(tenantId)
          const result = yield* ask(tenantId)
          return { result, rows: yield* ledger(tenantId) }
        }),
      )
      const { result, rows } = ok(exit)
      expect(result.costMicros).toBe(116_000n)
      expect(BigInt(String(rows[0]!.costMicros))).toBeGreaterThan(
        BigInt(String(rows[0]!.reservedCostMicros)),
      )
    })

    it('lets exactly as many calls be out at once as the tenant budget holds', async () => {
      const tenantId = randomUUID()
      const each = reservationOf()
      // room for three reservations and a half
      const budget = each * 3n + each / 2n
      const release = Deferred.makeUnsafe<void>()
      const { exit } = await runWith(
        Array.from({ length: 10 }, answer),
        (provider) =>
          Effect.gen(function* () {
            yield* enable(tenantId)
            const refused = yield* Ref.make(0)
            const allRefused = yield* Deferred.make<void>()
            // forked from this fiber, one after another, so all ten belong to it
            const fibers = yield* Effect.forEach(Array.from({ length: 10 }), () =>
              Effect.forkChild(
                ask(tenantId).pipe(
                  Effect.tapError(() =>
                    Ref.updateAndGet(refused, (n) => n + 1).pipe(
                      Effect.flatMap((n) =>
                        n === 7 ? Deferred.succeed(allRefused, undefined) : Effect.void,
                      ),
                    ),
                  ),
                  Effect.result,
                ),
              ),
            )
            // three out at the provider, seven turned away, all at once
            yield* provider.whenReceived(3)
            yield* Deferred.await(allRefused)
            const inFlight = yield* ledger(tenantId)
            yield* Deferred.succeed(release, undefined)
            const outcomes = yield* Effect.forEach(fibers, Fiber.join)
            return { outcomes, inFlight }
          }),
        {
          concurrency: 10,
          budgets: { callMicros: 2_000_000n, tenantMicros: budget, tenantWindowDays: 30 },
        },
        { hold: () => Deferred.await(release) },
      )
      const { outcomes, inFlight } = ok(exit)
      expect(inFlight.map((row) => row.status)).toEqual(['reserved', 'reserved', 'reserved'])
      const held = inFlight.reduce((sum, row) => sum + BigInt(String(row.reservedCostMicros)), 0n)
      expect(held).toBe(each * 3n)
      expect(held).toBeLessThanOrEqual(budget)
      const failures = outcomes.filter((outcome) => outcome._tag === 'Failure')
      expect(failures).toHaveLength(7)
      for (const outcome of failures) {
        expect((outcome as { failure: unknown }).failure).toMatchObject({ reason: 'tenant-budget' })
      }
    })
  })

  describe('what a request may carry', () => {
    it('sends no personal data and no image to a model that may not have them', async () => {
      const tenantId = randomUUID()
      const { exit, provider } = await run(
        [],
        Effect.gen(function* () {
          yield* enable(tenantId)
          const personal = yield* Effect.flip(
            ask(tenantId, { purpose: 'test.personal', dataClass: 'personal' }),
          )
          const image = yield* Effect.flip(
            ask(tenantId, {
              purpose: 'test.text-only',
              prompt: withImages({ type: 'file', mediaType: 'image/png', data: png(10, 10) }),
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

    it('refuses files it cannot measure or that exceed its limits, before anything is sent', async () => {
      const tenantId = randomUUID()
      const rejected: Prompt.FilePartEncoded[][] = [
        [{ type: 'file', mediaType: 'image/gif', data: png(10, 10) }],
        [{ type: 'file', mediaType: 'application/pdf', data: new Uint8Array([0x25, 0x50]) }],
        [{ type: 'file', mediaType: 'image/png', data: 'https://example.test/a.png' }],
        [{ type: 'file', mediaType: 'image/png', data: png(5000, 10) }],
        [{ type: 'file', mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) }],
        Array.from({ length: 5 }, () => ({
          type: 'file' as const,
          mediaType: 'image/png',
          data: png(10, 10),
        })),
      ]
      const { exit, provider } = await run(
        [],
        Effect.gen(function* () {
          yield* enable(tenantId)
          return yield* Effect.forEach(rejected, (files) =>
            Effect.flip(ask(tenantId, { prompt: withImages(...files) })),
          )
        }),
      )
      for (const error of ok(exit)) expect(error).toMatchObject({ reason: 'input-rejected' })
      expect(provider.requests).toEqual([])
    })

    it('reserves for an image by its size in pixels', () => {
      const profile = profileByCode('bailian/qwen4-max')!
      const small = inspectPrompt(
        Prompt.make(withImages({ type: 'file', mediaType: 'image/png', data: png(28, 28) })),
        profile,
        0,
      )
      const large = inspectPrompt(
        Prompt.make(withImages({ type: 'file', mediaType: 'image/png', data: png(1400, 700) })),
        profile,
        0,
      )
      if (!small.ok || !large.ok) throw new Error('both are sendable')
      expect(large.inputTokens - small.inputTokens).toBe(50 * 25 - 1)
    })

    it('treats a call outside a model limit, a purpose or a run ref that is not a code as a mistake', async () => {
      const tenantId = randomUUID()
      for (const extra of [
        { maxOutputTokens: 0 },
        { maxOutputTokens: 1.5 },
        { maxOutputTokens: 16385 },
        { purpose: '张三的申报' },
        { purpose: 'test.undeclared' },
        { dataClass: 'public' as const },
        { run: { ref: '20240001 张三', budgetMicros: 1n } },
      ]) {
        const { exit, provider } = await run(
          [answer()],
          Effect.gen(function* () {
            yield* enable(tenantId).pipe(Effect.ignore)
            return yield* ask(tenantId, extra)
          }),
        )
        expect(died(exit)).toContain('Llm.generateObject')
        expect(provider.requests).toEqual([])
      }
    })
  })

  describe('transactions', () => {
    it('refuses to call from inside a database transaction', async () => {
      const tenantId = randomUUID()
      const { exit, provider } = await run(
        [answer()],
        Effect.gen(function* () {
          yield* enable(tenantId)
          return yield* transaction(ask(tenantId))
        }),
      )
      expect(died(exit)).toContain('inside a database transaction')
      expect(provider.requests).toEqual([])
    })

    it('keeps the record of a sent call whatever the caller writes afterwards', async () => {
      const tenantId = randomUUID()
      const { exit } = await run(
        [answer()],
        Effect.gen(function* () {
          yield* enable(tenantId)
          // claim, call outside, write back: the write-back fails
          yield* transaction(Effect.void)
          yield* ask(tenantId)
          const failed = yield* Effect.flip(transaction(Effect.fail('write-back failed' as const)))
          return { failed, rows: yield* ledger(tenantId) }
        }),
      )
      const { failed, rows } = ok(exit)
      expect(failed).toBe('write-back failed')
      expect(rows.map((row) => row.status)).toEqual(['succeeded'])
    })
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
    // no profile is approved for production yet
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

  describe('retention', () => {
    const DAY = 86_400_000
    const call = (
      tenantId: string,
      fields: { settledAt: Date | null; createdAt?: Date; runRef?: string; cost?: bigint },
    ) =>
      db.query((k) =>
        k
          .insertInto('LlmCall')
          .values({
            tenantId,
            purpose: 'test.item',
            dataClass: 'synthetic',
            profile: 'bailian/qwen4-max',
            reservedCostMicros: 10_000n,
            runRef: fields.runRef ?? null,
            createdAt: fields.createdAt ?? fields.settledAt ?? new Date(),
            ...(fields.settledAt === null
              ? {}
              : {
                  status: 'succeeded',
                  costMicros: fields.cost ?? 10_000n,
                  settledAt: fields.settledAt,
                }),
          })
          .returning('id')
          .executeTakeFirstOrThrow(),
      )

    it('deletes calls settled more than three years ago and nothing it must keep', async () => {
      const tenant = randomUUID()
      const neighbour = randomUUID()
      const cutoff = ledgerCutoff(Date.now()).getTime()
      const { exit } = await run(
        [],
        Effect.gen(function* () {
          const expired = yield* call(tenant, { settledAt: new Date(cutoff - DAY) })
          const kept = yield* call(tenant, { settledAt: new Date(cutoff + DAY) })
          // never settled, so its retention has not begun
          const stillOut = yield* call(tenant, {
            settledAt: null,
            createdAt: new Date(cutoff - 10 * DAY),
          })
          // an old call of a run that still has a recent one
          const runRef = `test-run:${randomUUID()}`
          const oldOfLiveRun = yield* call(tenant, { settledAt: new Date(cutoff - DAY), runRef })
          yield* call(tenant, { settledAt: new Date(), runRef })
          const neighbourExpired = yield* call(neighbour, { settledAt: new Date(cutoff - DAY) })
          const recent = yield* call(tenant, { settledAt: new Date(), cost: 5_000n })

          const first = yield* purgeExpired({ batch: 1 })
          const again = yield* purgeExpired({ batch: 1 })
          const left = (yield* ledger(tenant)).map((row) => row.id)
          const neighbourLeft = yield* ledger(neighbour)
          return {
            first,
            again,
            left,
            neighbourLeft,
            ids: { expired, kept, stillOut, oldOfLiveRun, neighbourExpired, recent },
          }
        }),
      )
      const { first, again, left, neighbourLeft, ids } = ok(exit)
      // every tenant's expired calls go, a batch at a time, and a second run finds none of ours
      expect(first).toBeGreaterThanOrEqual(2)
      expect(again).toBe(0)
      expect(left).not.toContain(ids.expired.id)
      expect(left).toContain(ids.kept.id)
      expect(left).toContain(ids.stillOut.id)
      expect(left).toContain(ids.oldOfLiveRun.id)
      expect(left).toContain(ids.recent.id)
      expect(neighbourLeft).toEqual([])
    })

    it('leaves what the tenant window counts untouched', async () => {
      const tenantId = randomUUID()
      const runRef = `test-run:${randomUUID()}`
      const longest = 366 * DAY
      const { exit } = await run(
        [answer()],
        Effect.gen(function* () {
          yield* enable(tenantId)
          // the oldest call the longest window may count, and an expired one
          yield* call(tenantId, { settledAt: new Date(Date.now() - longest + DAY), cost: 30_000n })
          yield* call(tenantId, { settledAt: new Date(ledgerCutoff(Date.now()).getTime() - DAY) })
          yield* purgeExpired()
          // one more call: it fits only if the window still holds the old one
          const budget = { ref: runRef, budgetMicros: 10_000_000n }
          return yield* ask(tenantId, { run: budget })
        }),
        {
          budgets: {
            callMicros: 2_000_000n,
            tenantMicros: 30_000n + reservationOf() - 1n,
            tenantWindowDays: 366,
          },
        },
      )
      expect(Exit.isFailure(exit)).toBe(true)
      expect(inspect(exit, { depth: 8 })).toContain('tenant-budget')
    })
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
      after: {
        state: 'ready',
        profile: 'bailian/qwen4-max',
        generation: 5,
        images: true,
        maxOutputTokens: 16_384,
      },
    })
  })
})
