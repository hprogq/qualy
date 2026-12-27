import { normalizeInputSchema } from '@qualy/value-schema'
import { describe, expect, it } from 'vitest'
import {
  compilerIn,
  formulaLanguage,
  formulaLanguages,
  registerFormulaLanguage,
  type FormulaLanguageEntry,
} from '../src/client/language/index.ts'
import { localFormula } from '../src/client/language/local-calculator.ts'
import { tryFormula } from '../src/client/language/try-formula.ts'
import { workerCalls } from '../src/client/language/worker-calls.ts'
import type { FormulaText } from '../src/language/index.ts'

// What a page does with a formula by itself: it has it compiled and runs it,
// each where it can be stopped.

const parameters = normalizeInputSchema({
  type: 'object',
  properties: { points: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2 } },
  required: ['points'],
  additionalProperties: false,
})

/** a page that works it out by itself has no need of the server */
const nobody = () => Promise.reject(new Error('the server was asked'))

const openPlain = () =>
  new Worker(new URL('./support/plain.worker.tsx', import.meta.url), { type: 'module' })

describe('the languages of a page', () => {
  it('are there from when they register until they take it back', () => {
    const entry: FormulaLanguageEntry = {
      id: 'plain',
      name: 'Plain',
      load: () => Promise.reject(new Error('nobody asks')),
    }
    expect(formulaLanguage('plain')).toBeUndefined()
    const leave = registerFormulaLanguage(entry)
    expect(formulaLanguage('plain')).toBe(entry)
    expect(formulaLanguages()).toEqual([entry])
    leave()
    expect(formulaLanguages()).toEqual([])
  })
})

describe('a compiler in a worker', () => {
  it('makes a program that runs here', async () => {
    const compile = compilerIn(openPlain)
    const { program, problems } = await compile({ source: 'give points', parameters })
    expect(problems).toEqual([])
    expect(
      await tryFormula(
        { program: program!, parameters, source: '', language: 'plain' },
        [
          { input: { points: '2.50' } },
          { input: { points: 'two' } },
          { input: { points: '1' }, expected: '1.00' },
        ],
        nobody,
      ),
    ).toEqual([
      { outcome: 'amount', amount: '2.5' },
      { outcome: 'invalid', problems: [expect.objectContaining({ parameter: 'points' })] },
      { outcome: 'amount', amount: '1' },
    ])
  })

  it('says what is wrong, and goes on with the next source', async () => {
    const compile = compilerIn(openPlain)
    const [wrong, broke, right] = await Promise.all(
      ['give size', 'compile badly', 'give 1'].map((source) => compile({ source, parameters })),
    )
    expect(wrong!.program).toBeNull()
    expect(wrong!.problems.map(({ code }) => code)).toEqual(['no-parameter'])
    expect(broke!.problems.map(({ code }) => code)).toEqual(['compiler-broke'])
    expect(right!.program).not.toBeNull()
  })

  it('is ended when it does not come to an end, and replaced', async () => {
    const ask = workerCalls<FormulaText, { program: Uint8Array | null }>(openPlain, {
      withinMs: 300,
      idleMs: 60_000,
    })
    expect(await ask({ source: 'compile forever', parameters })).toEqual({ failed: 'overrun' })
    expect(await ask({ source: 'give 1', parameters })).toMatchObject({
      answer: { program: expect.any(Uint8Array) },
    })
  })

  it('is missed rather than blamed on the formula when it cannot be loaded', async () => {
    const absent = compilerIn(
      () => new Worker(new URL('./support/absent.worker.tsx', import.meta.url), { type: 'module' }),
    )
    await expect(absent({ source: 'give 1', parameters })).rejects.toMatchObject({
      name: 'WorkerUnavailable',
    })
    const nowhere = compilerIn(() => new Worker('/nothing-here.js', { type: 'module' }))
    await expect(nowhere({ source: 'give 1', parameters })).rejects.toMatchObject({
      name: 'WorkerUnavailable',
    })
  })
})

describe('a formula that does not end', () => {
  it('ends the round, and the next one starts afresh', async () => {
    const compile = compilerIn(openPlain)
    const [endless, fine] = await Promise.all(
      ['loop', 'give 1'].map(async (source) => {
        const { program } = await compile({ source, parameters })
        return { program: program!, parameters, source, language: 'plain' }
      }),
    )
    const input = { points: '1' }
    expect(await tryFormula(endless!, [{ input }, { input }], nobody)).toEqual([
      { outcome: 'failed', failure: { kind: 'overrun' } },
      { outcome: 'not-run' },
    ])
    expect(await tryFormula(fine!, [{ input }], nobody)).toEqual([
      { outcome: 'amount', amount: '1' },
    ])
  })
})

describe('a published formula on the page a claim is judged on', () => {
  const portableOf = (program: Uint8Array) => ({
    program: btoa(String.fromCharCode(...program)),
  })
  const published = async (source: string) => {
    const { program } = await compilerIn(openPlain)({ source, parameters })
    return localFormula(portableOf(program!), parameters)!
  }

  it('says what it gives, or why it gives nothing', async () => {
    const give = await published('give points')
    // as the values are put together there: without a prototype
    const input = Object.assign(Object.create(null) as Record<string, unknown>, { points: '2.50' })
    expect(await give(input)).toEqual({ kind: 'amount', amount: '2.5' })
    const refuse = await published('refuse only the first five')
    expect(await refuse({ points: '1' })).toEqual({
      kind: 'refused',
      reason: 'only the first five',
    })
  })

  it('leaves it to the server where it is no program, or stops by itself', async () => {
    expect(localFormula(null, parameters)).toBeNull()
    expect(localFormula({ program: 7 }, parameters)).toBeNull()
    expect(await (await published('trap'))({ points: '1' })).toBeNull()
    const broken = localFormula(portableOf(new Uint8Array([0, 1, 2, 3])), parameters)!
    expect(await broken({ points: '1' })).toBeNull()
  })
})
