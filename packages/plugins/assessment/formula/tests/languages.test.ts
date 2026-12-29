import { Effect, Layer } from 'effect'
import { describe, expect, it } from 'vitest'
import {
  Sandbox,
  SandboxBroke,
  SandboxBusy,
  SandboxLacks,
  SandboxOverrun,
  SandboxUnavailable,
  type SandboxError,
} from '@qualy/plugin-sandbox/service'
import { sandboxInProcess, sandboxTestLayer } from '@qualy/plugin-sandbox/testkit'
import { op, programOf } from '@qualy/program/testkit'
import type { Json } from '@qualy/sandbox/module'
import { normalizeInputSchema } from '@qualy/value-schema'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { PROBLEMS_LIMIT } from '../src/language/index.ts'
import { FormulaLanguages, compileLanguages } from '../src/language/plugin.ts'
import { LanguageTools, languageToolsLayer } from '../src/server/languages.ts'
import { formulaRunner } from '../src/server/programs.ts'
import { PLAIN } from '../src/testkit/plain.ts'
import plainInSandbox from '../src/testkit/plain-sandbox.ts'

// What the server gets out of the language of a formula: found by its id
// alone, compiled and run where there is nothing to take, and read with care.

const PLUGIN = '@example/plugin-formula-plain'

const parameters = normalizeInputSchema({
  type: 'object',
  properties: { points: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2 } },
  required: ['points'],
  additionalProperties: false,
})

const inProcess = sandboxInProcess(new Map([[PLUGIN, plainInSandbox]]))

const run = <A, E>(
  effect: Effect.Effect<A, E, LanguageTools | Sandbox>,
  sandbox: Layer.Layer<Sandbox> = inProcess,
): Promise<A> =>
  Effect.runPromise(
    Effect.provide(
      effect,
      languageToolsLayer.pipe(
        Layer.provide(
          Layer.succeed(
            FormulaLanguages,
            compileLanguages([{ pluginId: PLUGIN, value: { ...PLAIN } }]),
          ),
        ),
        Layer.provideMerge(sandbox),
      ),
    ),
  )

const compile = (source: string, language: string = PLAIN.id) =>
  Effect.flatMap(LanguageTools, (tools) => tools.compile(language, { source, parameters }))

describe('the languages of an assembly', () => {
  it('are known by their id, and by the plugin that brought them', () => {
    expect([...compileLanguages([{ pluginId: PLUGIN, value: { ...PLAIN } }])]).toEqual([
      ['plain', { ...PLAIN, plugin: PLUGIN }],
    ])
  })

  it('cannot share an id, nor have one that is none', () => {
    const twice = ['@example/one', '@example/other'].map((pluginId) => ({
      pluginId,
      value: { ...PLAIN },
    }))
    expect(() => compileLanguages(twice)).toThrow(
      'two plugins bring the formula language "plain": @example/one and @example/other',
    )
    expect(() =>
      compileLanguages([{ pluginId: PLUGIN, value: { ...PLAIN, id: 'Plain text' } }]),
    ).toThrow('which is no id')
  })
})

describe('compiling a formula', () => {
  const runs = Effect.gen(function* () {
    const { program, problems, toolchain } = yield* compile('give points')
    const runner = yield* formulaRunner
    const ran = yield* runner({ program: program!, parameters }, [
      { points: '2.50' },
      { points: '0' },
    ])
    return { problems, toolchain, ran }
  })

  it.each([
    ['in this process', inProcess],
    [
      'in the sandbox',
      sandboxTestLayer(
        new Map([[PLUGIN, new URL('../src/testkit/plain-sandbox.ts', import.meta.url).href]]),
      ),
    ],
  ])('answers with a program that runs, %s', async (_where, sandbox) => {
    const { problems, toolchain, ran } = await run(runs, sandbox)
    expect(problems).toEqual([])
    expect(toolchain).toEqual({ plain: '1' })
    expect(ran.map(({ answer }) => answer)).toEqual([
      { outcome: 'amount', amount: '2.5' },
      { outcome: 'amount', amount: '0' },
    ])
    expect(ran.every(({ cpuMs }) => cpuMs !== null && cpuMs >= 0)).toBe(true)
  })

  it('passes on what is wrong with the source, and no more than anybody reads', async () => {
    const { program, problems } = await run(compile('give 1\ngive size'))
    expect(program).toBeNull()
    expect(problems.map(({ code, at }) => [code, at?.line])).toEqual([['no-parameter', 2]])
    const many = await run(compile('what\n'.repeat(PROBLEMS_LIMIT * 3)))
    expect(many.problems).toHaveLength(PROBLEMS_LIMIT)
  })

  it('names a language that is not here', async () => {
    expect(await run(Effect.flip(compile('give 1', 'fortran')))).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_LANGUAGE_MISSING',
      language: 'fortran',
    })
  })
})

describe('a compiler that does not answer', () => {
  /** a sandbox whose tool comes to this, whatever it is asked */
  const answering = (use: Effect.Effect<Json, SandboxError>) =>
    Layer.succeed(Sandbox, {
      run: () => Effect.succeed([]),
      use: () => use,
      ask: () => Effect.fail(new SandboxLacks()),
    })

  it.each([
    ['compiler-overrun', new SandboxOverrun()],
    ['compiler-broke', new SandboxBroke()],
  ])('is said of the formula when the formula is what it fell over: %s', async (code, error) => {
    const { program, problems } = await run(compile('give 1'), answering(Effect.fail(error)))
    expect(program).toBeNull()
    expect(problems).toMatchObject([{ severity: 'error', at: null, code }])
  })

  it.each([
    ['nobody is there', Effect.fail(new SandboxUnavailable({ reason: 'gone' }))],
    ['everybody is busy', Effect.fail(new SandboxBusy())],
    ['the plugin has no compiler', Effect.fail(new SandboxLacks())],
    ['the answer is none', Effect.succeed({ program: 'AAAA' })],
    ['the program is none', Effect.succeed({ program: 'AAAA', problems: [], toolchain: {} })],
    [
      'the program computes with floating point',
      Effect.succeed({
        program: Buffer.from(
          programOf({ run: [0x43, 0, 0, 0, 0x3f, ...op.drop, ...op.constant(0)] }),
        ).toString('base64'),
        problems: [],
        toolchain: {},
      }),
    ],
  ])('is an outage when %s', async (_why, use) => {
    expect(await run(Effect.flip(compile('give 1')), answering(use))).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE',
    })
  })
})

describe('a question about the text', () => {
  const question = { ask: 'explain', at: { line: 1, column: 1 } } as const
  const as = { tenantId: 'some-tenant', userId: 'somebody', sessionId: 'a-window' }
  const ask = (language: string = PLAIN.id) =>
    Effect.flatMap(LanguageTools, (tools) =>
      tools.ask(language, {
        formula: { source: 'give 1', parameters },
        as,
        question,
      }),
    )

  it('goes to the plugin of the language, with what the text does not say', async () => {
    const asked: unknown[] = []
    const range = { line: 1, column: 1, endLine: 1, endColumn: 5 }
    const answer = await run(
      ask(),
      Layer.succeed(Sandbox, {
        run: () => Effect.succeed([]),
        use: () => Effect.fail(new SandboxLacks()),
        ask: (about) => {
          asked.push(about)
          return Effect.succeed({ words: 'an amount', range }) as never
        },
      }),
    )
    expect(answer).toEqual({ ask: 'explain', found: { words: 'an amount', range } })
    expect(asked).toEqual([
      {
        plugin: PLUGIN,
        // one to a person, whatever window they ask from, and no name of theirs
        conversation: hashCanonicalJson([as.tenantId, as.userId]),
        about: { parameters },
        text: 'give 1',
        question,
      },
    ])
  })

  it('may stay without an answer, which stops nothing else', async () => {
    expect(await run(Effect.flip(ask()))).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_HELP_UNAVAILABLE',
    })
    expect(await run(Effect.flip(ask('fortran')))).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_LANGUAGE_MISSING',
    })
  })
})
