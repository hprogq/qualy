import { describe, expect, it } from 'vitest'
import type { FormulaText } from '@qualy/plugin-assessment-formula/language'
import { runFormula } from '@qualy/plugin-assessment-formula/language/run'
import { languageContract } from '@qualy/plugin-assessment-formula/testkit/language-contract'
import { loadProgram } from '@qualy/program'
import { normalizeInputSchema, type InputSchema } from '@qualy/value-schema'
import { compileFormula } from '../src/compiler/index.ts'
import { RESERVED } from '../src/compiler/names.ts'
import { LIBRARY, freshCompiler, readLibrary } from '../src/compiler/node.ts'
import { demonstrationSource } from '../src/compiler/starter.ts'

const library = readLibrary(LIBRARY)
const compile = (formula: FormulaText) => compileFormula(freshCompiler(), library, formula)

const score = (body: string) =>
  `fn score(given : Input) -> Decimal raise Refusal {\n${body
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n')}\n}\n`

const parameters = (properties: InputSchema['properties']) =>
  normalizeInputSchema({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  })
const NOTHING = parameters({})

/**
 * What some bodies come to, each written the way an author writes one. They
 * are compiled together, as the branches of one formula.
 */
const comeTo = (bodies: readonly string[]): readonly string[] => {
  const which = parameters({ which: { type: 'integer', minimum: 0, maximum: bodies.length } })
  const { program, problems } = compile({
    source: score(
      `match given.which {\n${bodies
        .map((body, at) => `  ${at} => {\n${body}\n  }\n`)
        .join('')}  _ => refuse("")\n}`,
    ),
    parameters: which,
  })
  if (program === null) throw new Error(problems.map(({ message }) => message).join('; '))
  const loaded = loadProgram(program)
  return bodies.map((_, at) => {
    const answer = runFormula(loaded, which, { which: at })
    return answer.outcome === 'amount'
      ? answer.amount
      : answer.outcome === 'refused'
        ? `refused: ${answer.reason}`
        : `failed: ${answer.failure.kind}`
  })
}

const NO_NUMBERS = ['', '-', '1.', '.5', '1e3', ' 1', '1,5', '1.2.3']
const NO_DAYS = ['2026-02-29', '2026-13-01', '2026-00-10', '2026-9-1', '20260901', '']

/** bodies beside what each comes to */
const holds = (expected: Readonly<Record<string, string>>) =>
  expect(
    Object.fromEntries(
      comeTo(Object.keys(expected)).map((came, at) => [Object.keys(expected)[at], came]),
    ),
  ).toEqual(expected)

describe('a language formulas are written in', () => {
  const contract = languageContract(() => ({
    compile,
    sources: {
      kinds: score(`if !given.active { refuse(given.words) }
let more = if given.grade == SecondBest { dec("1") } else { dec("0") }
let late = if given.on >= date("2026-09-01") { dec("2") } else { dec("0") }
given.rate * whole(given.count) + more + late`),
      constant: score('dec("1.5")'),
      hoards: score(`let all = []
for _ in 0..<1000000 { all.push(dec("0.1")) }
all.iter().fold(init=dec("0"), (sum, one) => sum + one)`),
      deep: `fn down(n : Int64) -> Int64 { down(n + 1) + 1 }\n${score('whole(down(0))')}`,
      third: score('dec("1") / dec("3")'),
      precise: score('dec("0.00001")'),
      demonstration: demonstrationSource({ worth: '每次的分值', most: '最高 6 分' }),
      broken: { source: score('let base = dec("1")\nbase + 1'), line: 3 },
    },
  }))
  it.each(contract)('$name', ({ run }) => run())
})

describe('numbers', () => {
  it('stay exact through all four operations', () => {
    holds({
      'dec("0.1") + dec("0.2")': '0.3',
      'dec("1") - dec("0.999")': '0.001',
      'dec("2.00") * dec("0.50")': '1',
      'dec("1") / dec("3") * dec("1.5")': '0.5',
      '(dec("1") / dec("3") * dec("1.5")).round(0)': '1',
      'dec("10") / dec("4")': '2.5',
      '-dec("1.50")': '-1.5',
      'dec("0") - dec("0.0")': '0',
      'dec("99999999999999999999.5") - dec("99999999999999999999")': '0.5',
    })
  })

  it('round halves away from zero, and up and down on both sides of it', () => {
    holds({
      'dec("2.345").round(2)': '2.35',
      'dec("-2.345").round(2)': '-2.35',
      'dec("2.344").round(2)': '2.34',
      'dec("-2.5").round(0)': '-3',
      'dec("2.3").round(4)': '2.3',
      'dec("2.39").floor(1)': '2.3',
      'dec("-2.31").floor(1)': '-2.4',
      'dec("2.01").ceil(0)': '3',
      'dec("-2.9").ceil(0)': '-2',
      'dec("3").ceil(0)': '3',
    })
  })

  it('compare by what they are worth', () => {
    holds({
      'max(dec("1.10"), dec("1.1"))': '1.1',
      'min(dec("-1"), dec("-2"))': '-2',
      'if dec("1.10") == dec("1.1") { dec("1") } else { dec("0") }': '1',
      'if dec("1") / dec("3") < dec("0.34") { dec("1") } else { dec("0") }': '1',
      'dec("-1.5").abs()': '1.5',
    })
  })

  it('come from whole numbers of either size', () => {
    holds({
      'let mut n = 0\nfor _ in 0..<3 { n += 1 }\nwhole(n) + whole(4L)': '7',
      'whole(max(2, 3)) * whole([1, 2].length())': '6',
      'whole(given.which) + dec("0.5")': '2.5',
    })
  })

  it('are said in a reason as they are written', () => {
    holds({
      'refuse("at least \\{dec("2.50")}, not \\{dec("1") / dec("8")}")':
        'refused: at least 2.5, not 0.125',
    })
  })

  it('fail when there is no such number', () => {
    const none = NO_NUMBERS.map((text) => `dec("" + "${text}")`)
    holds(
      Object.fromEntries(
        [...none, 'dec("1") / dec("0")', 'dec("1").round(-1)'].map((body) => [
          body,
          'failed: broke',
        ]),
      ),
    )
  })

  it('agree with whole numbers of a hundred-thousandth, wherever those can tell', () => {
    let seed = 20261224
    const next = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed % below
    }
    const text = (units: bigint, places: number) => {
      const digits = (units < 0n ? -units : units).toString().padStart(places + 1, '0')
      return `${units < 0n ? '-' : ''}${digits.slice(0, -places)}.${digits.slice(-places)}`
    }
    const expected: Record<string, string> = {}
    for (let at = 0; at < 120; at += 1) {
      const [a, b] = [BigInt(next(2_000_001) - 1_000_000), BigInt(next(2_000_001) - 1_000_000)]
      const [x, y] = [`dec("${text(a, 2)}")`, `dec("${text(b, 3)}")`]
      const product = a * b
      const half = product < 0n ? -(10n ** 2n) / 2n : 10n ** 2n / 2n
      expected[`(${x} * ${y}).round(3) + ${x} - ${y}`] = text(
        ((product + half) / 10n ** 2n) * 100n + a * 1000n - b * 100n,
        5,
      )
    }
    const shortest = (value: string) => value.replace(/\.?0+$/, '').replace(/^-0$/, '0')
    holds(
      Object.fromEntries(Object.entries(expected).map(([body, came]) => [body, shortest(came)])),
    )
  })
})

describe('dates', () => {
  it('know the calendar', () => {
    const days = (later: string, earlier: string) =>
      `whole(date("${later}").days_since(date("${earlier}")))`
    const day = 24 * 60 * 60 * 1000
    const pairs = [
      ['2026-03-01', '2026-02-28'],
      ['2028-03-01', '2028-02-28'],
      ['2100-03-01', '2100-02-28'],
      ['2026-09-01', '2027-09-01'],
      ['2026-12-23', '1999-01-01'],
      ['2400-02-29', '1600-02-29'],
      ['9999-12-31', '0100-01-01'],
      ['0004-03-01', '0000-02-29'],
    ] as const
    holds({
      ...Object.fromEntries(
        pairs.map(([later, earlier]) => [
          days(later, earlier),
          String((Date.parse(later) - Date.parse(earlier)) / day),
        ]),
      ),
      'whole(date("2026-09-01").month() * 100 + date("2026-09-01").day())': '901',
      'refuse(date("0987-06-05").to_string())': 'refused: 0987-06-05',
    })
  })

  it('fail when there is no such day', () => {
    holds({
      ...Object.fromEntries(
        NO_DAYS.map((text) => [`whole(date("" + "${text}").day())`, 'failed: broke']),
      ),
      'whole(date("2028-02-29").day())': '29',
    })
  })
})

describe('what is written as a number or a day and is none', () => {
  const wrong = (body: string) =>
    compile({ source: score(body), parameters: NOTHING }).problems.map(({ code, at }) => [
      code,
      at?.line,
      at?.column,
      at?.endColumn,
    ])

  it('is found before the formula runs, wherever it stands', () => {
    expect(wrong('let some = dec( "1,5" ) + dec("2")\nsome + dec("")')).toEqual([
      ['number', 2, 19, 24],
      ['number', 3, 14, 16],
    ])
    expect(wrong('whole(date("2026-02-30").day())')).toEqual([['date', 2, 14, 26]])
    for (const text of NO_NUMBERS) expect(wrong(`dec("${text}")`), text).toHaveLength(1)
    for (const text of NO_DAYS) expect(wrong(`whole(date("${text}").day())`), text).toHaveLength(1)
  })

  it("is none of anybody's business in a comment or a text", () => {
    expect(wrong('// as in dec("1,5")\nrefuse("write dec(1,5) or \\"dec(\\"")')).toEqual([])
    expect(wrong('dec("-0.60") + whole(date("2028-02-29").day())')).toEqual([])
  })
})

describe('what a formula sees', () => {
  it('is its parameters, whatever they are called', () => {
    const words = [...RESERVED].filter((word) => word !== '_' && !word.endsWith('_'))
    for (let at = 0; at < words.length; at += 60) {
      const properties = parameters(
        Object.fromEntries(
          words
            .slice(at, at + 60)
            .map((word) => [word, { type: 'integer', minimum: 0, maximum: 9 }]),
        ),
      )
      const { problems } = compile({ source: score('dec("1")'), parameters: properties })
      expect(problems.filter(({ severity }) => severity === 'error')).toEqual([])
    }
  })

  it('has nothing in it that reaches outside', () => {
    expect(() => comeTo(['println("x")\ndec("1")'])).toThrow('println is unbound')
    const { problems } = compile({
      source: `extern "wasm" fn now() -> Int = "host" "now"\n${score('whole(now())')}`,
      parameters: NOTHING,
    })
    expect(problems.map(({ code }) => code)).toEqual(['outside'])
  })

  it('has no instruction in it that the next processor would answer otherwise', () => {
    const picking = (swizzle: string) =>
      compile({
        source: `extern "wasm" fn pick(at : Int) -> Int =
  #|(func (param i32) (result i32)
  #|  (i8x16.extract_lane_u 0
  #|    (${swizzle} (i8x16.splat (i32.const 1)) (i8x16.splat (local.get 0)))))
${score('whole(pick(16))')}`,
        parameters: NOTHING,
      })
    const codes = ({ problems }: ReturnType<typeof picking>) => problems.map(({ code }) => code)
    expect(codes(picking('i8x16.relaxed_swizzle'))).toEqual(['instruction'])
    expect(codes(picking('i8x16.swizzle'))).toEqual([])
  })

  it('has no floating point in it, wherever that came from', () => {
    const count = parameters({ count: { type: 'integer', minimum: 0, maximum: 9 } })
    const found = (condition: string, more = '') => {
      const source = `${score(
        `// not 0.5, nor "Double"\nif ${condition} { dec("1.5") } else { dec("0.5") }`,
      )}${more}`
      return compile({ source, parameters: count }).problems.map(({ code, at }) => [
        code,
        at && source.split('\n')[at.line - 1]!.slice(at.column - 1, at.endColumn - 1),
      ])
    }
    expect(found('given.count.to_double() * 0.35 > 1.0')).toEqual([['float', 'to_double']])
    expect(found('[1.5, 2.][given.count.to_int()] > 1.75')).toEqual([['float', '1.5']])
    const inside = `extern "wasm" fn halved(n : Int) -> Int =
  #|(func (param i32) (result i32)
  #|  (i32.trunc_f64_s (f64.div (f64.convert_i32_s (local.get 0)) (f64.const 2))))
`
    expect(found('halved(given.count.to_int()) > 1', inside)).toEqual([['float', null]])
    expect(found('given.count > 1')).toEqual([])
    // what is never reached is no part of the program
    const never = 'fn never(n : Int) -> Int {\n  (n.to_double() * 0.5).to_int()\n}\n'
    expect(found('given.count > 1', never)).toEqual([['1', 'never']])
  })
})
