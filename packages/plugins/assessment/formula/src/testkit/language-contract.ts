/**
 * What every language formulas are written in has to get right.
 *
 * Written once and run by each language's own tests. A language brings a few
 * small sources that say in its words what is described here; the checks
 * compile them the way the library would and hold the programs to the same
 * answers. A language that passes can be used without anything else in the
 * product learning about it.
 *
 * Plain functions rather than a vitest suite, so that the package does not
 * bring a test runner to whoever installs it.
 */

import { inspectProgram, loadProgram, usesFloats } from '@qualy/program'
import { normalizeInputSchema, type InputSchema } from '@qualy/value-schema'
import {
  parameterIssues,
  type FormulaAnswer,
  type FormulaCompilation,
  type FormulaText,
} from '../language/index.ts'
import { DEMONSTRATION } from '../language/demonstration.ts'
import { runFormula } from '../language/run.ts'

export interface LanguageUnderTest {
  readonly compile: (formula: FormulaText) => FormulaCompilation | Promise<FormulaCompilation>
  readonly sources: {
    /**
     * With `KINDS`: refuses in the words of `words` unless `active`; otherwise
     * `rate` times `count`, one more for `second_best`, and two more from the
     * first of September 2026 on.
     */
    readonly kinds: string
    /** one and a half, whatever it is given */
    readonly constant: string
    /** the tenth part of one, a million times over, or as often as its memory lasts */
    readonly hoards: string
    /** calls itself without end */
    readonly deep: string
    /** a third, which no number of places can say */
    readonly third: string
    /** an amount of more places than a score has */
    readonly precise: string
    /** the rule of `DEMONSTRATION`, as the language shows it to somebody new to it */
    readonly demonstration: string
    /** does not compile, for a reason on the given line */
    readonly broken: { readonly source: string; readonly line: number }
  }
}

export interface LanguageCheck {
  readonly name: string
  readonly run: () => Promise<void>
}

const schema = (properties: InputSchema['properties']) =>
  normalizeInputSchema({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  })

/** one parameter of every kind there is */
export const KINDS = schema({
  words: { type: 'string', title: 'What to say' },
  count: { type: 'integer', minimum: -1_000_000_000_000, maximum: 1_000_000_000_000 },
  rate: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 18 },
  grade: { type: 'string', enum: ['first', 'second_best'] },
  active: { type: 'boolean' },
  on: { type: 'string', format: 'date' },
})

const NOTHING = schema({})

/** names that mean something of their own in one language or another */
const AWKWARD = (
  'type match let fn if else class def end none some self this new null true input output value ' +
  'date text string int number decimal given score main run put take result list map package ' +
  'import return level_1 level1 a_b ab a1_b a1b x'
).split(' ')

const assert = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message)
}

const said = (answer: FormulaAnswer): string => JSON.stringify(answer)

export const languageContract = (subject: () => LanguageUnderTest): readonly LanguageCheck[] => {
  const compiled = async (formula: FormulaText): Promise<Uint8Array> => {
    const { program, problems } = await subject().compile(formula)
    assert(program !== null, `it does not compile: ${JSON.stringify(problems)}`)
    return program!
  }
  const answers = async (
    formula: FormulaText,
    cases: readonly (readonly [Readonly<Record<string, unknown>>, FormulaAnswer])[],
  ): Promise<void> => {
    const program = loadProgram(await compiled(formula))
    for (const [input, expected] of cases) {
      const answer = runFormula(program, formula.parameters, input)
      assert(
        said(answer) === said(expected),
        `${JSON.stringify(input).slice(0, 200)} came to ${said(answer)}, not ${said(expected)}`,
      )
    }
  }
  const amount = (value: string): FormulaAnswer => ({ outcome: 'amount', amount: value })
  const fails = async (source: string, ...kinds: readonly string[]): Promise<void> => {
    const program = loadProgram(await compiled({ source, parameters: NOTHING }))
    const answer = runFormula(program, NOTHING, {})
    assert(
      answer.outcome === 'failed' && kinds.includes(answer.failure.kind),
      `it came to ${said(answer)}, not to a failure (${kinds.join(', ')})`,
    )
  }
  const input = {
    words: '',
    count: 3,
    rate: '0.1',
    grade: 'first',
    active: true,
    on: '2026-08-31',
  }

  return [
    {
      name: 'computes with every kind of parameter, and exactly',
      run: () =>
        answers({ source: subject().sources.kinds, parameters: KINDS }, [
          [input, amount('0.3')],
          [{ ...input, grade: 'second_best' }, amount('1.3')],
          [{ ...input, on: '2026-09-01' }, amount('2.3')],
          [{ ...input, on: '9999-12-31', grade: 'second_best' }, amount('3.3')],
          [{ ...input, on: '0001-01-01', count: 0 }, amount('0')],
          [{ ...input, count: -3 }, amount('-0.3')],
          [{ ...input, count: 10, rate: '0.05' }, amount('0.5')],
          [{ ...input, count: 999_999_999_999, rate: '0.0001' }, amount('99999999.9999')],
          // eighteen places against twelve digits: neither of the usual
          // number types of a machine holds what is in between
          [
            { ...input, count: 1_000_000_000_000, rate: '0.000000000000123400' },
            { outcome: 'amount', amount: '0.1234' },
          ],
        ]),
    },
    {
      name: 'refuses in the words it was given, whatever they are',
      run: () =>
        answers(
          { source: subject().sources.kinds, parameters: KINDS },
          ['材料不足', '🏅 "quoted" \\ and\nmore\ttext', '', 'x'.repeat(2_048)].map((words) => [
            { ...input, active: false, words },
            { outcome: 'refused', reason: words },
          ]),
        ),
    },
    {
      name: 'shows itself with a rule that comes to what is said of it',
      run: () =>
        answers(
          { source: subject().sources.demonstration, parameters: DEMONSTRATION.parameters },
          Object.values(DEMONSTRATION.examples).map(({ input: told, expected }) => [
            told,
            amount(expected),
          ]),
        ),
    },
    {
      name: 'needs nothing to be given',
      run: () =>
        answers({ source: subject().sources.constant, parameters: NOTHING }, [[{}, amount('1.5')]]),
    },
    {
      name: 'has room for the longest texts it can be told',
      run: async () => {
        const names = Array.from({ length: 64 }, (_, at) => `text_${String(at)}`)
        const parameters = schema(
          Object.fromEntries(names.map((name) => [name, { type: 'string', maxLength: 10_000 }])),
        )
        const longest = Object.fromEntries(names.map((name) => [name, '长'.repeat(10_000)]))
        await answers({ source: subject().sources.constant, parameters }, [
          [longest, amount('1.5')],
        ])
      },
    },
    {
      name: 'takes every name a parameter or an option may have',
      run: async () => {
        const awkward = [...AWKWARD, 'n'.repeat(64)]
        const parameters = schema(
          Object.fromEntries([
            ...awkward.map((name) => [name, { type: 'integer', minimum: 0, maximum: 9 }]),
            ['options', { type: 'string', enum: awkward }],
            ['more_options', { type: 'string', enum: awkward }],
          ]) as InputSchema['properties'],
        )
        assert(parameterIssues(parameters).length === 0, 'the check itself names something wrongly')
        const given = Object.fromEntries(awkward.map((name) => [name, 1]))
        await answers({ source: subject().sources.constant, parameters }, [
          [{ ...given, options: 'type', more_options: 'level_1' }, amount('1.5')],
        ])
      },
    },
    {
      name: 'explains nothing to the compiler with what people wrote about a parameter',
      run: () =>
        answers(
          {
            source: subject().sources.constant,
            parameters: schema({
              kind: {
                type: 'string',
                title: '*/ """ \r\n } \u2028 # -->',
                enum: ['one'],
                'x-qualy-enumLabels': { one: '\n}\n"""*/' },
              },
              level: { type: 'integer', minimum: 0, maximum: 1, description: 'a\nb\u0000c' },
            }),
          },
          [[{ kind: 'one', level: 1 }, amount('1.5')]],
        ),
    },
    {
      name: 'fails when its memory does not last',
      run: () => fails(subject().sources.hoards, 'broke'),
    },
    {
      name: 'fails when it calls itself without end',
      run: () => fails(subject().sources.deep, 'too-deep', 'broke'),
    },
    {
      name: 'does not round an amount nobody asked it to round',
      run: async () => {
        await fails(subject().sources.third, 'amount-invalid')
        await fails(subject().sources.precise, 'amount-invalid')
      },
    },
    {
      name: 'says where a source is wrong',
      run: async () => {
        const { source, line } = subject().sources.broken
        const { program, problems } = await subject().compile({ source, parameters: NOTHING })
        assert(program === null, 'it compiles')
        assert(
          problems.some(({ severity, at }) => severity === 'error' && at?.line === line),
          `line ${String(line)} is not among ${JSON.stringify(problems)}`,
        )
      },
    },
    {
      name: 'says where it reads what it is given, if it says so at all',
      run: async () => {
        const { kinds: source, constant } = subject().sources
        const { uses } = await subject().compile({ source, parameters: KINDS })
        if (uses === undefined) return
        const lines = source.split(/\r\n|\r|\n/)
        for (const name of Object.keys(KINDS.properties)) {
          const places = uses[name] ?? []
          assert(places.length > 0, `it does not say where it reads ${name}`)
          assert(
            places.every(
              ({ line, column, endLine, endColumn }) =>
                endLine >= line && lines[line - 1]!.slice(column - 1) !== '' && endColumn > 0,
            ),
            `it reads ${name} where there is nothing: ${JSON.stringify(places)}`,
          )
        }
        const nowhere = await subject().compile({ source: constant, parameters: KINDS })
        assert(Object.keys(nowhere.uses ?? {}).length === 0, 'it reads what it never looks at')
        assert(
          nowhere.problems.filter(({ unused }) => unused !== undefined).length ===
            Object.keys(KINDS.properties).length,
          'it does not say that nothing it is given is used',
        )
      },
    },
    {
      name: 'makes the same program of the same formula, and says what with',
      run: async () => {
        const formula = { source: subject().sources.kinds, parameters: KINDS }
        const [one, other] = [await subject().compile(formula), await subject().compile(formula)]
        assert(
          one.program !== null &&
            other.program !== null &&
            one.program.length === other.program.length &&
            one.program.every((byte, at) => byte === other.program![at]),
          'the two programs differ',
        )
        assert(inspectProgram(one.program!).length === 0, 'it is no program')
        assert(!usesFloats(one.program!), 'it computes with floating point')
        const names = Object.entries(one.toolchain)
        assert(
          names.length > 0 && names.every(([name, version]) => name !== '' && version !== ''),
          'the toolchain is not named',
        )
        assert(
          JSON.stringify(one.toolchain) === JSON.stringify(other.toolchain),
          'the toolchain differs',
        )
      },
    },
  ]
}
