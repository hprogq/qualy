import { randomUUID } from 'node:crypto'
import { Clock, Duration, Effect, Exit, Fiber, Schema } from 'effect'
import { TestClock } from 'effect/testing'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { literal } from '@qualy/text'
import {
  createTestContext,
  postgresAvailable,
  runSql,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import { compileFeatures, type AiBackground } from '../src/plugin.ts'
import { permits, profileByCode, type ModelProfile } from '../src/profiles.ts'
import { derive, keyOf } from '../src/server/conditions.ts'
import { LlmConfig, type LlmSettings } from '../src/server/config.ts'
import { db } from '../src/server/db.ts'
import { makeOutflow, makePace } from '../src/server/pace.ts'
import { rerankUrl } from '../src/server/rerank.ts'
import { LlmFeatures } from '../src/server/features.ts'
import { Llm, type GenerateObjectRequest } from '../src/server/service.ts'
import {
  scriptedProvider,
  testAccess,
  testSettings,
  withoutPeople,
  type ProviderReply,
} from '../src/testkit/index.ts'
import { feature, minutes, ok, rows, run } from './support/tenant.ts'

// An ability whose questions are not all for the same model: pages are read by
// one, looked up by two others, and what goes to each is only what that step
// said it sends.

const named = (id: string) => ({ id: `mail.${id}`, label: literal(id) })

const sorting: AiBackground = {
  kind: 'background',
  code: 'mail.sorting',
  name: literal('Sorting the mail'),
  purpose: named('purpose'),
  data: [
    { ...named('letters'), class: 'personal' },
    { ...named('subjects'), class: 'tenant_content' },
  ],
  retention: [{ ...named('kept'), duration: 'P90D' }],
  basis: named('basis'),
  steps: [
    { id: 'read', kind: 'chat' },
    { id: 'locate', kind: 'chat', data: ['mail.letters'], optional: true },
    { id: 'place', kind: 'embedding', data: ['mail.subjects'], optional: true },
    { id: 'order', kind: 'rerank', data: ['mail.subjects'], optional: true },
  ],
}
const catalog = [feature, sorting, minutes]

const allowing = (profile: ModelProfile): ModelProfile => ({
  ...profile,
  dataClasses: [...profile.dataClasses, 'personal'],
})
const flash = allowing(profileByCode('tokenhub/hy4-flash')!)
const letters = allowing(profileByCode('bailian/qwen3.5-ocr')!)
/** held to a shape by its provider */
const strict = allowing(profileByCode('bailian/qwen3.8-flash')!)

const deployment = (over: Partial<LlmSettings> = {}) =>
  testSettings({
    providers: new Map([
      ['bailian', { ...testAccess, apiUrl: 'https://provider.test/compatible-mode/v1' }],
      ['tokenhub', testAccess],
    ]),
    featureProfiles: new Map([
      ['mail.sorting', flash],
      ['mail.sorting:locate', letters],
    ]),
    ...over,
  })

/** who answers for the steps it can do without, and for none of the others */
const ELSEWHERE = {
  _tag: 'destination',
  id: letters.recipientId,
  region: letters.regionId,
} as const

const Letter = Schema.Struct({ from: Schema.String, pages: Schema.NullOr(Schema.Number) })
const said = (content: string, over: Partial<{ incomplete: 'length' }> = {}): ProviderReply => ({
  content,
  usage: { prompt: 100, completion: 20 },
  ...over,
})
const placed = (...vectors: readonly (readonly number[])[]): ProviderReply => ({
  body: {
    model: 'm',
    // providers may answer in any order
    data: vectors.map((embedding, index) => ({ index, embedding })).toReversed(),
    usage: { prompt_tokens: 7, total_tokens: 7 },
  },
})

describe.runIf(postgresAvailable)('the steps of an ability', () => {
  let context: TestContext
  beforeAll(async () => {
    context = await createTestContext('llm-steps')
  })
  afterAll(() => context?.dispose())

  /** an institution that has everything open, as this deployment says it now */
  const opened = (tenantId: string) =>
    Effect.gen(function* () {
      const settings = yield* LlmConfig
      for (const item of catalog) {
        yield* db.query((k) =>
          k
            .insertInto('LlmFeature')
            .values({
              tenantId,
              feature: item.code,
              enabled: true,
              conditions: [...(derive(settings, catalog, item)?.terms ?? [])],
              changedAt: new Date(),
              changedBy: randomUUID(),
            })
            .execute(),
        )
      }
    })

  const on = async <A, E>(
    replies: readonly ProviderReply[],
    effect: (input: {
      tenantId: string
      llm: typeof Llm.Service
      provider: ReturnType<typeof scriptedProvider>
      asked: { tenantId: string; capability: string; basis: Effect.Effect<boolean> }
    }) => Effect.Effect<A, E, any>,
    over: Partial<LlmSettings> = {},
  ) => {
    const tenantId = randomUUID()
    const provider = scriptedProvider(replies)
    return ok(
      await run(
        context.url,
        Effect.gen(function* () {
          yield* opened(tenantId)
          const asked = { tenantId, capability: sorting.code, basis: Effect.succeed(true) }
          return yield* effect({ tenantId, llm: yield* Llm, provider, asked })
        }),
        { features: catalog, provider, settings: deployment(over) },
      ),
    )
  }

  const ledger = (tenantId: string) =>
    Effect.map(
      runSql(
        sql`select step, profile, data_class, status, error_code, cost_micros::int as cost
            from llm_calls where tenant_id = ${tenantId} order by created_at, id`,
      ),
      (result) => rows<Record<string, unknown>>(result),
    )

  const letter = {
    schema: Letter,
    objectName: 'letter',
    prompt: 'Who wrote it?',
    maxOutputTokens: 500,
  } satisfies Partial<GenerateObjectRequest<unknown, Record<string, unknown>, never>>

  it('asks each its own model, and says in the ledger which step it was', () =>
    on(
      [said('{"from":"Lin","pages":2}'), said('10,20,30,40 Dear all')],
      ({ llm, asked, provider, tenantId }) =>
        Effect.gen(function* () {
          const read = yield* llm.generateObject({
            ...asked,
            ...letter,
            step: 'read',
            temperature: 0,
          })
          expect(read.value).toEqual({ from: 'Lin', pages: 2 })
          expect(read.text).toBe('{"from":"Lin","pages":2}')
          const words = yield* llm.generateText({
            ...asked,
            step: 'locate',
            prompt: 'Copy it.',
            maxOutputTokens: 500,
          })
          expect(words.value).toBe('10,20,30,40 Dear all')
          // the shape is left to the prompt where being held to it costs answers
          expect(provider.requests.map(({ url, body }) => [url, body.model])).toEqual([
            ['https://provider.test/v1/chat/completions', 'hy4-flash'],
            ['https://provider.test/compatible-mode/v1/chat/completions', 'qwen3.5-ocr'],
          ])
          expect(provider.requests[0]!.body).toMatchObject({
            response_format: { type: 'json_object' },
            temperature: 0,
            thinking: { type: 'disabled' },
          })
          expect(provider.requests[1]!.body).not.toHaveProperty('response_format')
          expect(yield* ledger(tenantId)).toMatchObject([
            {
              step: 'read',
              profile: 'tokenhub/hy4-flash',
              data_class: 'personal',
              status: 'succeeded',
            },
            { step: 'locate', profile: 'bailian/qwen3.5-ocr', data_class: 'personal' },
          ])
        }),
    ))

  it('reads an object however it is dressed, and says what was wrong with one it cannot', () =>
    on(
      [
        said('```json\n{"from":"Lin","pages":null}\n```'),
        said('{"from":"Lin"'),
        said('{"from":7,"pages":null}'),
        said('  '),
        said('{"from":"Lin","pages":1', { incomplete: 'length' }),
      ],
      ({ llm, asked, tenantId }) =>
        Effect.gen(function* () {
          const ask = llm.generateObject({ ...asked, ...letter, step: 'read' })
          expect((yield* ask).value).toEqual({ from: 'Lin', pages: null })
          for (let n = 0; n < 3; n++) {
            expect(yield* Effect.flip(ask)).toMatchObject({ _tag: 'LLM_OUTPUT_INVALID' })
          }
          // too much to say is no slip, and asking the same again would not help
          expect(yield* Effect.flip(ask)).toMatchObject({
            _tag: 'LLM_PROVIDER_FAILED',
            kind: 'incomplete',
          })
          expect((yield* ledger(tenantId)).map((row) => row['error_code'])).toEqual([
            null,
            'output-malformed-json',
            'output-schema-mismatch',
            'output-empty',
            'output-cut-short',
          ])
        }),
    ))

  it('tells an answer that was cut short from a broken one where the provider keeps the shape', () =>
    on(
      [said('{"from":"Lin"'), said('{"from":"Lin","pages":1', { incomplete: 'length' })],
      ({ llm, asked, tenantId }) =>
        Effect.gen(function* () {
          const ask = llm.generateObject({ ...asked, ...letter, step: 'read' })
          expect(yield* Effect.flip(ask)).toMatchObject({ _tag: 'LLM_OUTPUT_INVALID' })
          expect(yield* Effect.flip(ask)).toMatchObject({
            _tag: 'LLM_PROVIDER_FAILED',
            kind: 'incomplete',
          })
          expect((yield* ledger(tenantId)).map((row) => row['error_code'])).toEqual([
            'output-malformed-json',
            'output-cut-short',
          ])
        }),
      { featureProfiles: new Map([['mail.sorting', strict]]) },
    ))

  it('asks the second model only when told that the first did not answer', () =>
    on(
      [said('{"from":"a","pages":1}'), said('{"from":"b","pages":1}'), said('10,20,30,40 c')],
      ({ llm, asked, provider }) =>
        Effect.gen(function* () {
          const ask = (spare: boolean) =>
            llm.generateObject({ ...asked, ...letter, step: 'read', spare })
          yield* ask(false)
          yield* ask(true)
          // one with no second model goes on asking the first
          yield* llm.generateText({
            ...asked,
            step: 'locate',
            spare: true,
            prompt: 'Copy it.',
            maxOutputTokens: 500,
          })
          expect(provider.requests.map(({ body }) => body.model)).toEqual([
            'hy4-flash',
            'qwen3.8-flash',
            'qwen3.5-ocr',
          ])
        }),
      {
        spareProfiles: new Map([
          ['mail.sorting', allowing(profileByCode('bailian/qwen3.8-flash')!)],
        ]),
      },
    ))

  it('places texts among others, in their order and as many as a provider takes at once', () =>
    on(
      [
        placed(...Array.from({ length: 10 }, (_, n) => [n, 0])),
        placed([10, 0], [11, 0]),
        { body: { model: 'm', data: [], usage: null } },
      ],
      ({ llm, asked, provider, tenantId }) =>
        Effect.gen(function* () {
          const texts = Array.from({ length: 12 }, (_, n) => `text ${n}`)
          const { vectors, profile } = yield* llm.embed({ ...asked, step: 'place', texts })
          expect(vectors.map(([first]) => first).toSorted((a, b) => a! - b!)).toEqual(
            texts.map((_, n) => n),
          )
          expect(profile).toBe('bailian/qwen3.7-text-embedding')
          expect(provider.requests.map(({ body }) => (body.input as string[]).length)).toEqual([
            10, 2,
          ])
          expect(provider.requests[0]!.body).toMatchObject({ dimensions: 1024 })
          expect(
            yield* Effect.flip(llm.embed({ ...asked, step: 'place', texts: ['a'] })),
          ).toMatchObject({ _tag: 'LLM_OUTPUT_INVALID' })
          // seven tokens at half a yuan a million, and what was never said charged in full
          const costs = (yield* ledger(tenantId)).map((row) => row['cost'])
          expect(costs.slice(0, 2)).toEqual([4, 4])
          expect(costs[2]).toBeGreaterThan(4)
        }),
      // one after the other, so the script answers in order
      { backgroundConcurrency: 1 },
    ))

  it('puts passages in order, and is told how long to wait when asked too often', () =>
    on(
      [
        {
          body: {
            results: [
              { index: 2, relevance_score: 0.9 },
              { index: 0, relevance_score: 0.2 },
              { index: 9, relevance_score: 0.1 },
            ],
            usage: { total_tokens: 30 },
          },
        },
        { status: 429, headers: { 'retry-after': '7' } },
        { transportFailure: true },
      ],
      ({ llm, asked, provider, tenantId }) =>
        Effect.gen(function* () {
          const ask = llm.rank({
            ...asked,
            step: 'order',
            query: 'stamps',
            documents: ['a', 'b', 'c'],
            top: 3,
          })
          expect(yield* ask).toEqual([
            { index: 2, relevance: 0.9 },
            { index: 0, relevance: 0.2 },
          ])
          expect(provider.requests[0]).toMatchObject({
            url: 'https://provider.test/compatible-api/v1/reranks',
            body: { model: 'qwen3.7-text-rerank', query: 'stamps', top_n: 3 },
          })
          expect(yield* Effect.flip(ask)).toMatchObject({
            kind: 'rate-limited',
            retryAfterSeconds: 7,
          })
          expect(yield* Effect.flip(ask)).toMatchObject({ kind: 'unreachable' })
          expect(
            (yield* ledger(tenantId)).map((row) => [row['status'], row['data_class']]),
          ).toEqual([
            ['succeeded', 'tenant_content'],
            ['failed', 'tenant_content'],
            ['unknown', 'tenant_content'],
          ])
        }),
    ))

  it('goes on without what has come to a step it can do without', () =>
    on([said('{"from":"Lin","pages":2}')], ({ llm, asked, provider, tenantId }) =>
      Effect.gen(function* () {
        // it was opened when one provider answered for all of it
        yield* runSql(sql`
          update llm_features
          set conditions = (
            select jsonb_agg(one) from jsonb_array_elements(conditions) one
            where one->>'_tag' <> 'destination' or one->>'id' = ${flash.recipientId})
          where tenant_id = ${tenantId} and feature = ${sorting.code}`)
        yield* llm.generateObject({ ...asked, ...letter, step: 'read' })
        const others: readonly Effect.Effect<unknown, unknown, any>[] = [
          llm.generateText({ ...asked, step: 'locate', prompt: 'Copy it.', maxOutputTokens: 500 }),
          llm.embed({ ...asked, step: 'place', texts: ['a'] }),
          llm.rank({ ...asked, step: 'order', query: 'stamps', documents: ['a'], top: 1 }),
        ]
        for (const refused of others) {
          expect(yield* Effect.flip(refused)).toMatchObject({
            _tag: 'LLM_REFUSED',
            reason: 'step-unconfirmed',
          })
        }
        // nothing went out for them, and nothing was written down
        expect(provider.requests).toHaveLength(1)
        expect(yield* ledger(tenantId)).toHaveLength(1)
        // whoever is asked about it is asked about as much as was confirmed
        const features = yield* LlmFeatures
        const confirmed = yield* features.confirmedIn(tenantId, sorting.code)
        expect(confirmed).toEqual(expect.arrayContaining([...features.needed(sorting.code)]))
        expect(confirmed).not.toContain(keyOf(ELSEWHERE))
        expect(features.needed(sorting.code, 'place')).toContain(keyOf(ELSEWHERE))
      }),
    ))

  it('refuses a question that is none of its own', () =>
    on([], ({ llm, asked }) =>
      Effect.gen(function* () {
        const died = (effect: Effect.Effect<unknown, unknown, any>) =>
          Effect.map(Effect.exit(effect), (exit) => String(Exit.isFailure(exit) && exit.cause))
        const ask = (step?: string) =>
          llm.generateObject({ ...asked, ...letter, ...(step && { step }) })
        expect(yield* died(ask())).toContain('without one of its steps')
        expect(yield* died(ask('burn'))).toContain('declares no step "burn"')
        expect(yield* died(ask('place'))).toContain('no chat model')
        const { basis: _, ...without } = asked
        expect(
          yield* died(
            llm.generateObject({ ...without, ...letter, capability: minutes.code, step: 'read' }),
          ),
        ).toContain('declares no step "read"')
      }),
    ))
})

describe('what an institution is told of the steps', () => {
  const terms = (over: Partial<LlmSettings> = {}, item: AiBackground = sorting) =>
    derive(deployment(over), [feature, item], item)
  const destinations = (over: Partial<LlmSettings> = {}) =>
    terms(over)?.profiles.map(({ code }) => code)

  it('is every provider they reach, the second ones too', () => {
    expect(destinations()).toEqual([
      'tokenhub/hy4-flash',
      'bailian/qwen3.5-ocr',
      'bailian/qwen3.7-text-embedding',
      'bailian/qwen3.7-text-rerank',
    ])
    const spare = allowing(profileByCode('bailian/qwen3.8-flash')!)
    expect(destinations({ spareProfiles: new Map([['mail.sorting', spare]]) })).toContain(
      spare.code,
    )
  })

  it('is told apart: what all of it rests on, and what only a step it can do without does', () => {
    const rests = (over: Partial<LlmSettings> = {}, step?: string) =>
      terms(over)!.needs(step).map(keyOf)
    for (const step of [undefined, 'read']) {
      expect(rests({}, step)).not.toContain(keyOf(ELSEWHERE))
    }
    for (const step of ['locate', 'place', 'order']) {
      expect(rests({}, step)).toEqual([...rests(), keyOf(ELSEWHERE), ...rests({}, step).slice(-1)])
    }
    // where the reading itself may go there, nothing of it goes on without that
    const spare = allowing(profileByCode('bailian/qwen3.8-flash')!)
    expect(rests({ spareProfiles: new Map([['mail.sorting', spare]]) })).toContain(keyOf(ELSEWHERE))
  })

  it('leaves out a step no model serves here, unless the ability is nothing without it', () => {
    const blind = withoutPeople('bailian/qwen3.5-ocr')
    // that one may have nothing about people: the letters are not located
    expect(
      destinations({
        featureProfiles: new Map([
          ['mail.sorting', flash],
          ['mail.sorting:locate', blind],
        ]),
      }),
    ).toEqual([
      'tokenhub/hy4-flash',
      'bailian/qwen3.7-text-embedding',
      'bailian/qwen3.7-text-rerank',
    ])
    expect(terms({ featureProfiles: new Map([['mail.sorting:locate', letters]]) })).toBeUndefined()
  })

  it('holds each step to what its own data may be sent to', () => {
    // subjects are not about people, so they go where letters may not
    expect(permits(withoutPeople('bailian/qwen3.7-text-rerank'), 'development', 'personal')).toBe(
      false,
    )
    expect(destinations()).toContain('bailian/qwen3.7-text-rerank')
  })

  it('takes whatever is about people for made up where the deployment says so', () => {
    const plain = {
      featureProfiles: new Map([['mail.sorting', withoutPeople('tokenhub/hy4-flash')]]),
    }
    expect(terms(plain)).toBeUndefined()
    const told = terms({ ...plain, madeUp: true })
    expect(told?.profiles).not.toHaveLength(0)
    // and the terms still say what kind of data it is
    expect(told?.terms).toContainEqual({ _tag: 'data', id: 'mail.letters', class: 'personal' })
  })

  it.each([
    [{ steps: [{ id: 'Read', kind: 'chat' }] }, 'has a step'],
    [
      {
        steps: [
          { id: 'read', kind: 'chat' },
          { id: 'read', kind: 'chat' },
        ],
      },
      'twice',
    ],
    [{ steps: [{ id: 'read', kind: 'chat', data: ['mail.stamps'] }] }, 'does not declare it'],
    [{ steps: [{ id: 'read', kind: 'chat', data: [] }] }, 'sends nothing'],
  ] as [Partial<AiBackground>, string][])(
    'is refused when it cannot be told plainly',
    (over, why) => {
      expect(() => compileFeatures([feature, { ...sorting, ...over }])).toThrow(why)
    },
  )
})

describe('the pace of a model', () => {
  it('holds the background back once its share of a minute is used, and nobody who waits', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const pace = makePace(10)
        // eight of ten are the background's
        for (let n = 0; n < 8; n++) yield* pace.take
        yield* pace.note
        const next = yield* Effect.forkChild(pace.take)
        yield* TestClock.adjust(Duration.seconds(59))
        expect(next.pollUnsafe()).toBeUndefined()
        yield* TestClock.adjust(Duration.seconds(1))
        yield* Fiber.join(next)
      }).pipe(Effect.scoped, Effect.provide(TestClock.layer())),
    ))
})

describe('the line of a server', () => {
  const at = (outflow: ReturnType<typeof makeOutflow>, bytes: number) =>
    Effect.andThen(outflow(bytes), Clock.currentTimeMillis)

  it('is taken by one after another, each for as long as what it sends', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        // a kilobyte a second
        const outflow = makeOutflow(1_000)
        const began = yield* Clock.currentTimeMillis
        const all = yield* Effect.forEach([2_000, 500, 100], (bytes) =>
          Effect.forkChild(at(outflow, bytes)),
        )
        yield* TestClock.adjust(Duration.seconds(10))
        const sent = yield* Effect.forEach(all, Fiber.join)
        // what stands first goes at once, and the next as soon as it is through
        expect(sent.map((time) => time - began)).toEqual([0, 2_000, 2_500])
        // a line nobody used for a while owes nobody anything
        const now = yield* Clock.currentTimeMillis
        expect((yield* at(outflow, 100)) - now).toBe(0)
      }).pipe(Effect.scoped, Effect.provide(TestClock.layer())),
    ))

  it('is left to the next by whoever gives up waiting for it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const outflow = makeOutflow(1_000)
        const began = yield* Clock.currentTimeMillis
        yield* outflow(1_000)
        const gone = yield* Effect.forkChild(outflow(60_000))
        yield* Effect.yieldNow
        yield* Fiber.interrupt(gone)
        const next = yield* Effect.forkChild(at(outflow, 10))
        yield* TestClock.adjust(Duration.seconds(1))
        expect((yield* Fiber.join(next)) - began).toBe(1_000)
      }).pipe(Effect.scoped, Effect.provide(TestClock.layer())),
    ))
})

describe('where passages are sent to be put in order', () => {
  it('is beside the endpoint for chat, for a provider that has both', () => {
    expect(rerankUrl('https://x.test/compatible-mode/v1')).toBe('https://x.test/compatible-api/v1')
    expect(rerankUrl('https://x.test/v1')).toBe('https://x.test/v1')
  })
})
