import { describe, expect, it } from 'vitest'
import { normalizeInputSchema, type InputSchema } from '@qualy/value-schema'
import { compileFormula } from '../src/compiler/index.ts'
import { LIBRARY, freshCompiler, readLibrary } from '../src/compiler/node.ts'
import { starterSource } from '../src/compiler/starter.ts'
import { GUIDE } from '../src/guide.ts'

// What people and assistants are shown to begin from has to be a formula.

const library = readLibrary(LIBRARY)
const problemsOf = (source: string, properties: InputSchema['properties']) => {
  const parameters = normalizeInputSchema({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  })
  const { program, problems } = compileFormula(freshCompiler(), library, { source, parameters })
  expect(program === null).toBe(problems.some(({ severity }) => severity === 'error'))
  return problems.map(({ message }) => message)
}

const kinds = {
  award_level: { type: 'string', enum: ['national', 'second_best'] },
  rate: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2 },
  times: { type: 'integer', minimum: 0, maximum: 9 },
  active: { type: 'boolean' },
  held_on: { type: 'string', format: 'date' },
  words: { type: 'string', maxLength: 20 },
} as const satisfies InputSchema['properties']

describe('the guide', () => {
  it('shows a formula that compiles', () => {
    const [, example] = /```moonbit\n([\s\S]*?)```/.exec(GUIDE) ?? []
    const { award_level, rate, times, held_on } = kinds
    expect(problemsOf(example!, { award_level, rate, times, held_on })).toEqual([])
  })

  it('writes every other thing it names the way it is written', () => {
    const body = `  let all = [given.rate, dec("0.6"), whole(given.times)]
  let days = given.held_on.days_since(date("2026-01-31")) + given.held_on.year()
  let more = given.held_on.month() + given.held_on.day() + min(given.times, 3) + 1
  let mut sum = whole(days + more)
  for i in 0..<given.times.to_int() { if i < all.length() { sum += all[i].abs() } }
  if (!given.active && given.type_ == Top_3) || given.times > 3 { return max(sum, dec("1")) }
  if given.words == "" { refuse("empty") }
  (sum / dec("3")).round(2) + sum.floor(0) + sum.ceil(0)`
    expect(
      problemsOf(`fn score(given : Input) -> Decimal raise Refusal {\n${body}\n}\n`, {
        ...kinds,
        type: { type: 'string', enum: ['top_3', 'rest'] },
      }),
    ).toEqual(['The parameter `award_level` is never used.'])
  })
})

describe('the formula to begin from', () => {
  const names = Object.keys(kinds) as (keyof typeof kinds)[]

  it.each([[], ...names.map((name) => [name])])('compiles with one parameter: %s', (...only) => {
    const properties = Object.fromEntries(only.map((name) => [name, kinds[name]]))
    // a text says nothing about how much
    expect(
      problemsOf(starterSource({ type: 'object', properties } as InputSchema), properties),
    ).toEqual(
      only
        .filter((name) => name === 'words' || name === 'held_on')
        .map((name) => `The parameter \`${name}\` is never used.`),
    )
  })

  it('has a line for every option of the first choice', () => {
    expect(starterSource({ type: 'object', properties: kinds } as unknown as InputSchema)).toBe(
      `fn score(given : Input) -> Decimal raise Refusal {
  match given.award_level {
    National => dec("0")
    SecondBest => dec("0")
  }
}
`,
    )
  })
})
