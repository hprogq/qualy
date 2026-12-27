import fs from 'node:fs'
import type { FormulaText } from '@qualy/plugin-assessment-formula/language'
import type { CompiledFormula } from '@qualy/plugin-assessment-formula/language/sandbox'
import type { Completion, LanguageQuestion } from '@qualy/sandbox/language'
import { openSandbox } from '@qualy/sandbox/testkit'
import { normalizeInputSchema } from '@qualy/value-schema'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compileFormula } from '../src/compiler/index.ts'
import { LIBRARY, freshCompiler, readLibrary } from '../src/compiler/node.ts'

// What this plugin brings the sandbox, asked the way the server asks it.

const PLUGIN = '@qualy/plugin-assessment-formula-moonbit'
const parameters = normalizeInputSchema({
  type: 'object',
  properties: {
    level: {
      type: 'string',
      enum: ['national', 'regional'],
      title: 'Level',
      'x-qualy-enumLabels': { national: 'National', regional: 'Regional' },
    },
    credits: {
      type: 'string',
      format: 'qualy-decimal',
      title: 'Credits',
      'x-qualy-maxScale': 2,
      'x-qualy-minimum': '0',
      'x-qualy-maximum': '100',
    },
  },
  required: ['level', 'credits'],
  additionalProperties: false,
})

const source = `/// What a level is worth.
fn points(level : Level, times~ : Int) -> Decimal {
  match level {
    National => dec("3") * whole(times)
    Regional => dec("1.5")
  }
}

fn score(given : Input) -> Decimal raise Refusal {
  let base = points(given.level, times=2)
  if given.credits < dec("1") { refuse("too few") }
  max(base, given.credits.round(2))
}
`

/** the place `plus` characters into the first `words` of the source */
const at = (words: string, plus = 0) => {
  const lines = source.slice(0, source.indexOf(words) + plus).split('\n')
  return { line: lines.length, column: lines.at(-1)!.length + 1 }
}

let sandbox: Awaited<ReturnType<typeof openSandbox>>
beforeAll(async () => {
  const module = new URL('../src/sandbox/index.ts', import.meta.url).href
  sandbox = await openSandbox({ modules: new Map([[PLUGIN, module]]) })
})
afterAll(() => sandbox.close())

describe('the compiler in the sandbox', () => {
  const compile = async (text: FormulaText): Promise<CompiledFormula> => {
    const { answer } = await Effect.runPromise(
      sandbox.client.Use({ plugin: PLUGIN, request: { ...text }, deadlineMs: 20_000 }),
    )
    return answer as unknown as CompiledFormula
  }

  it('makes the very program the author has tried', async () => {
    const { uses: _forThePage, ...here } = compileFormula(freshCompiler(), readLibrary(LIBRARY), {
      source,
      parameters,
    })
    const there = await compile({ source, parameters })
    expect(there).toEqual({ ...here, program: Buffer.from(here.program!).toString('base64') })
  })

  it('says what is wrong and where', async () => {
    const wrong = source.replace('given.credits.round(2)', 'given.level')
    const { program, problems } = await compile({ source: wrong, parameters })
    expect(program).toBeNull()
    expect(problems).toEqual([
      expect.objectContaining({
        severity: 'error',
        at: expect.objectContaining({ line: 12, column: 13 }) as object,
      }),
    ])
  })
})

// The tools behind it are fetched apart (`scripts/toolchain.ts`). A developer
// may do without; where the product is checked they have to be there.
const fetched = fs.existsSync(new URL('../toolchain/made.json', import.meta.url))

describe.skipIf(!fetched && process.env.CI === undefined)('the help while writing', () => {
  const ask = async (question: LanguageQuestion) => {
    const { answer } = await Effect.runPromise(
      sandbox.client.Ask({
        plugin: PLUGIN,
        conversation: 'one',
        about: { parameters },
        text: source,
        question,
        deadlineMs: 10_000,
      }),
    )
    return answer.found
  }

  it('knows the types formulas are written with, by the names they have there', async () => {
    const found = await ask({ ask: 'complete', at: at('given.credits.', 14) })
    expect(found).toContainEqual({
      label: 'round',
      kind: 2,
      detail: '(places : Int) -> Decimal',
      words: expect.stringContaining('half away from zero') as string,
      sort: 'a',
    })
  })

  it('completes the parameters of this formula and their options', async () => {
    const labels = async (words: string, plus: number) => {
      const found = (await ask({ ask: 'complete', at: at(words, plus) })) as readonly Completion[]
      return found.map(({ label }) => label)
    }
    expect(await labels('given.level', 6)).toEqual(expect.arrayContaining(['level', 'credits']))
    expect(await labels('National =>', 4)).toEqual(expect.arrayContaining(['National']))
  })

  it('explains, follows and renames what the author wrote', async () => {
    expect(await ask({ ask: 'explain', at: at('points(given', 2) })).toMatchObject({
      words: expect.stringMatching(
        /fn points\(level : Level, .*What a level is worth\./s,
      ) as string,
    })
    expect(await ask({ ask: 'define', at: at('points(given', 2) })).toMatchObject({ line: 2 })
    expect(await ask({ ask: 'rename', at: at('base = '), to: 'start' })).toHaveLength(2)
    expect(await ask({ ask: 'signature', at: at('points(given.level, ', 20) })).toMatchObject({
      label: '(level : Level, times~ : Int) -> Decimal',
      active: 1,
    })
  })

  it('leaves the names of the parameters to where they are kept', async () => {
    expect(await ask({ ask: 'define', at: at('given.credits', 8) })).toBeNull()
    expect(await ask({ ask: 'rename', at: at('given.credits', 8), to: 'other' })).toBeNull()
  })

  it('lays the text out without the marks its makers put in', async () => {
    const found = await ask({ ask: 'format' })
    expect(found).toContain('  if given.credits < dec("1") {\n    refuse("too few")\n  }\n')
    expect(found).not.toContain('///|')
  })
})
