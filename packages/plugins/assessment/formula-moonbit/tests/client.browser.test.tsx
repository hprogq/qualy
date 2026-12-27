import { beforeAll, describe, expect, it } from 'vitest'
import {
  formulaLanguage,
  type FormulaLanguageClient,
} from '@qualy/plugin-assessment-formula/language/client'
import { normalizeInputSchema, type InputSchema } from '@qualy/value-schema'
import register from '../src/client/register.ts'
import { MOONBIT } from '../src/language.ts'
import programs from './support/programs.json'
import { FORMULAS } from './support/programs.ts'

// The language as a page has it: the official compiler, in a worker.

const RELEASE = { release: { releaseId: 'test', clientProtocol: 1 } }

let moonbit: FormulaLanguageClient
beforeAll(async () => {
  document.documentElement.dataset['locale'] = 'zh-CN'
  register.setup!(RELEASE)
  moonbit = await formulaLanguage(MOONBIT.id)!.load()
})

const properties: InputSchema['properties'] = {
  award_level: { type: 'string', title: '获奖级别', enum: ['national', 'second_best'] },
  rate: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2 },
  times: { type: 'integer', minimum: 0, maximum: 9 },
}
const parameters = normalizeInputSchema({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})

/** uses every parameter, so that only what follows is wrong */
const score = (body: string) => `fn used(given : Input) -> Bool {
  given.award_level == National && given.rate > dec("1") && given.times > 1
}

fn score(given : Input) -> Decimal raise Refusal {
  if used(given) { return dec("9") }
  ${body}
}
`

/** what the page says of a source: the plugin's own words where it has some, or else the compiler's */
const wordsFor = async (source: string): Promise<readonly string[]> => {
  const formula = { source, parameters }
  const { problems } = await moonbit.compile(formula)
  return problems.map((problem) => moonbit.problemWords!(problem, formula) ?? problem.message)
}

describe('a formula compiled on the page', () => {
  it.each(Object.keys(FORMULAS))('is the very program the server makes: %s', async (name) => {
    const { program, problems, toolchain } = await moonbit.compile(FORMULAS[name])
    expect(problems).toEqual([])
    expect(toolchain).toEqual({ moonbit: expect.any(String), library: expect.any(String) })
    const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(program!))
    expect(new Uint8Array(hash).toHex()).toBe(programs[name as keyof typeof programs])
  })
})

describe('what is wrong with it', () => {
  it.each([
    ['2', '4014', 'Expr Type Mismatch\n        has type : Int\n        wanted   : Decimal'],
    ['given.bonus', '4091', 'The type Input has no field bonus.'],
    ['bonus', '4021', 'The value identifier bonus is unbound.'],
    ['dec("1"', '3002', 'Parse error, unexpected token `}`, you may expect `,` or `)`.'],
    ['let extra = 1\n  dec("2")', '2', "Unused variable 'extra'"],
  ])('is said as the compiler says it: %s', async (body, code, words) => {
    const formula = { source: score(body), parameters }
    const { problems } = await moonbit.compile(formula)
    const found = problems.find((problem) => problem.code === code)
    expect(found?.message).toBe(words)
    expect(moonbit.problemWords!(found!, formula)).toBeUndefined()
  })

  it('is in the reader’s language where the compiler has nothing to say', async () => {
    expect(await wordsFor('')).toEqual([
      '缺少入口函数 `fn score(given : Input) -> Decimal raise Refusal`',
    ])
    expect(await wordsFor(score('dec("0,6")'))).toEqual([
      '`"0,6"` 不是有效的数字，应写作 `dec("1.5")`',
    ])
    expect(await wordsFor(score('whole(date("2026-02-30").day())'))).toEqual([
      '`"2026-02-30"` 不是有效的日期，应写作 `date("2026-09-01")`',
    ])
    expect(
      await wordsFor(`extern "wasm" fn now() -> Int = "a" "b"\n${score('whole(now())')}`),
    ).toEqual(['公式不能调用外部函数'])
    expect(
      await wordsFor('fn score(given : Input) -> Decimal raise Refusal { given.rate }\n'),
    ).toEqual(['参数「获奖级别」未使用', '参数「times」未使用'])
    // nobody has to look at what a formula is given, whatever it is called
    const constant = { source: 'fn score(award : Input) -> Decimal { dec("1") }\n', parameters }
    expect((await moonbit.compile(constant)).problems.map(({ code }) => code)).toEqual(
      Array.from({ length: 3 }, () => 'parameter-unused'),
    )
  })
})

describe('a parameter written into a source', () => {
  it('goes by the name the language has for it', () => {
    const [begun, own] = [moonbit.bare, 'fn score(award : Input) -> Decimal { award.rate }']
    expect(moonbit.given!('award_level', begun)).toBe('given.award_level')
    expect(moonbit.given!('type', begun)).toBe('given.type_')
    // by whatever name its author has for all of them
    expect(moonbit.given!('type', own)).toBe('award.type_')
  })
})

describe('what the library says of itself', () => {
  it('is in the reader’s language, however the lines are broken', () => {
    expect(
      moonbit.helpWords!(
        '```moonbit\nfn Decimal::round(Decimal, Int) -> Decimal\n```\n---\n Rounded to so many places, a half away from zero:\n `x.round(2)`.\n',
      ),
    ).toBe(
      '```moonbit\nfn Decimal::round(Decimal, Int) -> Decimal\n```\n---\n 四舍五入到指定的小数位数，恰好一半时向远离零的方向进位：`x.round(2)`。\n',
    )
    expect(moonbit.helpWords!('获奖级别')).toBe('获奖级别')
  })
})
