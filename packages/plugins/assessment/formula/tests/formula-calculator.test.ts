import { Effect, Exit, Schema } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import {
  Sandbox,
  SandboxBusy,
  SandboxLacks,
  SandboxRefused,
  SandboxUnavailable,
  type SandboxError,
} from '@qualy/plugin-sandbox/service'
import type { FrozenCalculatorContract } from '@qualy/plugin-assessment/plugin'
import { REGEX_PROFILE_VERSION } from '@qualy/value-schema/regex'
import { ENUM_LABELS, VALUE_SCHEMA_PROFILE_VERSION } from '@qualy/value-schema'
import { formula1, formulaConfigSchema } from '../src/scoring/formula-calculator.ts'
import { FormulaLibrary } from '../src/server/library.ts'
import { FormulaRuntimeStore } from '../src/server/runtime-store.ts'
import { ok, publishedFormula, run, type Draft } from './support/library.ts'
import { seedFormulaFixture } from './support/stack.ts'

// formula@1 itself: the administrator's whole configuration is one exact
// version UUID; compile freezes that version's identity, verify and prepare
// hold a frozen plan to it field by field, and evaluate runs the published
// program. Neither compile nor verify may touch the sandbox - half of these
// run against one that dies on contact to prove it.

type Sandboxed = Sandbox['Service']

const over = (running: Sandboxed['run']) =>
  formula1.bind.pipe(
    Effect.provideService(Sandbox, {
      run: running,
      use: () => Effect.fail(new SandboxLacks()),
      ask: () => Effect.fail(new SandboxLacks()),
    }),
  )

/** any contact with this one is a defect */
const untouchable = over(() =>
  Effect.die(new Error('the sandbox must not be touched on this path')),
)

/** a sandbox that never answers, whatever it is asked */
const failing = (error: SandboxError) => over(() => Effect.fail(error))

/** gives back what it is told, unless it is told one of these */
const MOODY: Draft = {
  source: [
    'when mode is refuse: refuse not this one',
    'when mode is trap: trap',
    'when mode is words: give mode',
    'give value',
  ].join('\n'),
  parameters: {
    type: 'object',
    properties: {
      mode: {
        type: 'string',
        enum: ['fine', 'refuse', 'trap', 'words'],
        title: '模式',
        [ENUM_LABELS]: { fine: '正常', refuse: '拒绝', trap: '出错', words: '答非所问' },
      },
      value: { type: 'integer', minimum: 0, maximum: 10, title: '分值' },
    },
    required: ['mode', 'value'],
    additionalProperties: false,
  },
  examples: [{ name: 'fine', input: { mode: 'fine', value: 3 }, expected: '3' }],
}

const nowhere = '01920000-0000-7000-8000-0000000000aa'

describe.runIf(postgresAvailable)('the formula calculator', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-calculator')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  /** a published version, and the plan a question that runs it has frozen */
  const world = Effect.fnUntraced(function* (slug: string) {
    const f = yield* seedFormulaFixture(slug)
    const as = f.principal(f.authorA)
    const store = yield* FormulaRuntimeStore
    const { functionId, versionId } = yield* publishedFormula(as, '心情分', MOODY)
    const stored = yield* store.resolve({ tenantId: f.t, versionId })
    const runtimeRef = { kind: 'formula-version', id: versionId, sha256: stored.programSha256 }
    const frozen: FrozenCalculatorContract = {
      config: { versionId },
      contractHash: stored.parametersSha256,
      runtimeRef,
      inputSchema: stored.parameters,
      valueSchemaProfileVersion: VALUE_SCHEMA_PROFILE_VERSION,
      regexProfileVersion: REGEX_PROFILE_VERSION,
    }
    return {
      as,
      functionId,
      versionId,
      runtimeRef,
      frozen,
      host: { tenantId: f.t, batchId: nowhere },
    }
  })

  it('compiles the exact published identity, and gates only NEW bindings', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { as, functionId, versionId, runtimeRef, frozen, host } = yield* world('fc-compile')
          const library = yield* FormulaLibrary
          const bound = yield* untouchable
          const fresh = yield* bound.compile({ versionId }, host)
          // archiving the function closes the door to NEW bindings only
          yield* library.setStatus(functionId, 'archived', as)
          const refused = (config: unknown, previousRuntimeRef?: typeof runtimeRef) =>
            Effect.flip(bound.compile(config, { ...host, previousRuntimeRef }))
          return {
            fresh,
            frozen,
            archived: yield* refused({ versionId }),
            continued: yield* bound.compile(
              { versionId },
              { ...host, previousRuntimeRef: runtimeRef },
            ),
            corrupt: yield* refused({ versionId }, { ...runtimeRef, sha256: 'a'.repeat(64) }),
            alien: yield* refused({ versionId }, { ...runtimeRef, kind: 'something-else' }),
            unknown: yield* refused({ versionId: nowhere }),
            gone: yield* refused({ versionId: nowhere }, { ...runtimeRef, id: nowhere }),
            unread: yield* refused({ versionId, extra: true }),
          }
        }),
      ),
    )
    const { config, contractHash, runtimeRef, inputSchema } = outcome.frozen
    expect(outcome.fresh).toEqual({ config, contractHash, runtimeRef, inputSchema })
    // the SAME identity continues - archiving does not strand a question
    expect(outcome.continued).toEqual(outcome.fresh)
    expect(outcome).toMatchObject({
      archived: { kind: 'refusal', code: 'formula-function-archived' },
      // a matching id with a corrupt historical hash is a broken promise,
      // never quietly repaired by a resave
      corrupt: { kind: 'integrity', code: 'formula-continuation-corrupt' },
      alien: { kind: 'integrity', code: 'formula-previous-runtime-alien' },
      // a version that does not exist is the administrator's mistake on a
      // new binding, and a broken promise on one that already runs it
      unknown: { kind: 'refusal', code: 'formula-version-not-found' },
      gone: { kind: 'integrity', code: 'formula-runtime-missing' },
      unread: { kind: 'invariant', code: 'formula-config-invalid' },
    })
  })

  it('holds a frozen plan to the whole published fact, without the sandbox', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { versionId, runtimeRef, frozen, host } = yield* world('fc-frozen')
          const bound = yield* untouchable
          yield* bound.verify(frozen, host)
          const broken: readonly Partial<FrozenCalculatorContract>[] = [
            // a plan whose config grew a key, made consistent with itself,
            // passes the generic reader - and is refused here
            { config: { versionId, extra: true } },
            { config: { versionId: nowhere } },
            { runtimeRef: undefined },
            { runtimeRef: { ...runtimeRef, sha256: 'b'.repeat(64) } },
            { contractHash: 'c'.repeat(64) },
            {
              inputSchema: {
                ...frozen.inputSchema,
                properties: { value: frozen.inputSchema.properties['value']! },
              },
            },
          ]
          const kinds = yield* Effect.forEach(broken, (change) =>
            Effect.flip(bound.verify({ ...frozen, ...change }, host)).pipe(
              Effect.map(({ kind }) => kind),
            ),
          )
          // preparing proves the same and takes hold of the program, still
          // without the sandbox: only evaluating reaches it
          yield* bound.prepare(frozen, host)
          return kinds
        }),
      ),
    )
    expect(outcome).toEqual(outcome.map(() => 'integrity'))
    expect(outcome).toHaveLength(6)
  })

  it('gives an amount, and tells a refusal from a program that came to nothing', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { frozen, host } = yield* world('fc-evaluate')
          const rule = yield* (yield* formula1.bind).prepare(frozen, host)
          const fails = (mode: string) => Effect.flip(rule.evaluate({ mode, value: 1 }))
          return {
            amount: yield* rule.evaluate({ mode: 'fine', value: 7 }),
            refuse: yield* fails('refuse'),
            trap: yield* fails('trap'),
            words: yield* fails('words'),
          }
        }),
      ),
    )
    expect(outcome).toMatchObject({
      amount: '7',
      refuse: { kind: 'refusal', reason: 'not this one' },
      trap: { kind: 'execution', reason: expect.stringContaining('broke') },
      words: { kind: 'execution', reason: expect.stringContaining('amount-invalid') },
    })
  })

  it('leaves an account unavailable while the sandbox does not answer', async () => {
    // nothing of this is said about the formula, so nothing is scored and
    // nothing is held against the claim - but a program that this server read
    // before it was published cannot be refused for what it is
    const kinds = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { frozen, host } = yield* world('fc-outage')
          return yield* Effect.forEach(
            [
              new SandboxUnavailable({ reason: 'gone' }),
              new SandboxBusy(),
              new SandboxRefused({ issue: 'no program' }),
            ],
            (error) =>
              Effect.gen(function* () {
                const rule = yield* (yield* failing(error)).prepare(frozen, host)
                return (yield* Effect.flip(rule.evaluate({ mode: 'fine', value: 1 }))).kind
              }),
          )
        }),
      ),
    )
    expect(kinds).toEqual(['unavailable', 'unavailable', 'invariant'])
  })

  it('asks the sandbox once for what the program already answered, across reads', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { frozen, host } = yield* world('fc-remember')
          const sandbox = yield* Sandbox
          let asked = 0
          const bound = yield* over((program, calls) =>
            Effect.suspend(() => {
              asked += 1
              return sandbox.run(program, calls)
            }),
          )
          // two reads of the same account, each preparing the rule anew
          const rules = [yield* bound.prepare(frozen, host), yield* bound.prepare(frozen, host)]
          /** how often the sandbox was asked while both of them evaluated this */
          const askedFor = Effect.fnUntraced(function* (mode: string, value: number) {
            const before = asked
            for (const rule of rules) yield* Effect.exit(rule.evaluate({ mode, value }))
            return asked - before
          })
          return {
            amount: yield* askedFor('fine', 7),
            refusal: yield* askedFor('refuse', 1),
            // a program that came to nothing said nothing, and is asked again
            nothing: yield* askedFor('trap', 1),
            // something new is a new question
            other: yield* askedFor('fine', 2),
            again: yield* askedFor('fine', 7),
          }
        }),
      ),
    )
    expect(outcome).toEqual({ amount: 1, refusal: 1, nothing: 2, other: 1, again: 0 })
  })

  it('asks the sandbox in one message for what is wanted at the same moment', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { frozen, host } = yield* world('fc-together')
          const sandbox = yield* Sandbox
          const messages: number[] = []
          const bound = yield* over((program, calls) =>
            Effect.suspend(() => {
              messages.push(calls.length)
              return sandbox.run(program, calls)
            }),
          )
          const rule = yield* bound.prepare(frozen, host)
          const answers = yield* Effect.forEach(
            [
              { mode: 'fine', value: 4 },
              { mode: 'trap', value: 1 },
              { mode: 'fine', value: 5 },
              { mode: 'refuse', value: 6 },
            ],
            (input) => Effect.exit(rule.evaluate(input)),
            { concurrency: 'unbounded' },
          )
          return {
            messages,
            answers: answers.map((one) => (Exit.isSuccess(one) ? one.value : null)),
          }
        }),
      ),
    )
    // each has its own answer, and one that came to nothing is nobody else's trouble
    expect(outcome).toEqual({ messages: [4], answers: ['4', null, '5', null] })
  })
})

describe('the formula config language', () => {
  it('admits exactly { versionId } and refuses everything else at the seam', () => {
    const admitted = (raw: unknown) => Schema.is(formulaConfigSchema)(raw)
    const versionId = '01920000-0000-7000-8000-000000000001'
    expect(admitted({ versionId })).toBe(true)
    for (const wrong of [
      { versionId, extra: true },
      { versionId, tenantId: 'evil' },
      {},
      { versionId: 'rec-level' },
      { versionId: 42 },
      [versionId],
      'just-a-string',
      null,
    ]) {
      expect(admitted(wrong), JSON.stringify(wrong)).toBe(false)
    }
  })
})
