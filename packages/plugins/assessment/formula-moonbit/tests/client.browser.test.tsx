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

const wordsFor = async (source: string): Promise<readonly (string | undefined)[]> => {
  const formula = { source, parameters }
  const { problems } = await moonbit.compile(formula)
  return problems.map((problem) => moonbit.problemWords!(problem, formula))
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
    // values
    ['2', ['这里需要小数。数字写成 dec("1.5")，整数用 whole(…) 转换。']],
    ['given.rate * given.times', ['这里需要小数。数字写成 dec("1.5")，整数用 whole(…) 转换。']],
    ['dec(0.6)', ['数字要写在引号里，如 dec("0.6")。']],
    ['dec("0,6")', ['"0,6" 不是数字。数字的写法如 dec("1.5")。']],
    [
      'whole(date("2026-02-30").day())',
      ['"2026-02-30" 不是日期。日期的写法如 date("2026-09-01")。'],
    ],
    ['"1"', ['这里需要小数，实际是文本。']],
    ['if given.rate { dec("1") } else { dec("2") }', ['这里需要是或否，实际是小数。']],
    ['dec("1").round(given.times)', ['整数的类型不同，请加上 .to_int() 转换。']],
    ['whole(given.rate)', ['小数不能用在这里。']],
    ['whole(99999999999)', ['整数 99999999999 超出范围。']],
    [
      'let base = dec("1")',
      ['这里没有得出结果。最后一个表达式的值就是结果，用 if 时还要写出 else。'],
    ],
    // names
    ['rate', ['参数要写成 given.rate。']],
    ['bonus', ['找不到 bonus。']],
    ['given.bonus', ['没有名为 bonus 的参数。']],
    ['given.rate.sqrt()', ['小数没有 sqrt。']],
    ['let part : Money = dec("1")\n  part', ['没有名为 Money 的类型。']],
    ['@math.pow(1, 2)\n  dec("1")', ['公式里不能使用 @math。']],
    ['dec("1", "2")', ['参数个数不对，需要 1 个，实际有 2 个。']],
    // options
    [
      'match given.award_level { National => dec("1") }',
      ['还有情况没有处理。请逐一写出，或用 _ => 处理其余情况。'],
    ],
    [
      'match given.award_level { Third => dec("1"); _ => dec("2") }',
      ['AwardLevel 没有选项 Third。'],
    ],
    [
      'if given.award_level == "national" { dec("1") } else { dec("2") }',
      ['选项直接写名称，不加引号。'],
    ],
    // variables
    [
      'let sum = dec("1")\n  sum += dec("2")\n  sum',
      ['sum 不能重新赋值。需要改变的变量用 let mut 定义。'],
    ],
    ['let mut sum = dec("1")\n  sum', ['sum 从未改变，请去掉 mut。']],
    ['let extra = 1\n  dec("2")', ['变量 extra 没有用到。']],
    ['return dec("1")\n  dec("2")', ['这段代码不会执行。']],
    // writing
    ['dec（"1"）', ['“（”是全角符号，请改用半角符号。', '“）”是全角符号，请改用半角符号。']],
    ['dec("1', ['文本缺少结尾的引号。', '这里应为“,”或“)”，实际是“}”。']],
    ['dec("1"', ['这里应为“,”或“)”，实际是“}”。']],
    ['if used(given) and true { dec("1") } else { dec("2") }', ['这里不写“and”，请改写成“&&”。']],
    ['if not(used(given)) { dec("1") } else { dec("2") }', ['这里不写“not”，请改写成“!”。']],
    ['# note\n  dec("1")', ['这里不写“#”，请改写成“//”。']],
    ['dec("1") }', ['这里已在函数之外，前面可能多了一个大括号。']],
    ['let part dec("1")\n  part', ['这里应为“=”，实际是“dec”。']],
  ])('is said so that it can be put right: %s', async (body, expected) => {
    expect(await wordsFor(score(body))).toEqual(expect.arrayContaining(expected))
  })

  it('goes for what stands around the function too', async () => {
    const whole = score('dec("1")')
    expect(await wordsFor('')).toEqual([
      '公式必须定义 fn score(given : Input) -> Decimal raise Refusal。',
    ])
    expect(
      await wordsFor(`extern "wasm" fn now() -> Int = "a" "b"\n${score('whole(now())')}`),
    ).toEqual(['公式不能使用公式以外的功能。'])
    expect(await wordsFor(`enum AwardLevel { A }\n${whole}`)).toEqual([
      '名称 AwardLevel 已由参数使用，请换一个。',
    ])
    expect(await wordsFor(`fn used() -> Unit { () }\n${whole}`)).toEqual(['used 重复定义。'])
    expect(await wordsFor(`fn part(count) { whole(count) }\n${whole}`)).toEqual(
      expect.arrayContaining([
        '函数的参数和结果都要写明类型，如 fn part(count : Int64) -> Decimal。',
      ]),
    )
    expect(await wordsFor(`fn part() -> Decimal { refuse("no") }\n${whole}`)).toEqual([
      '可能拒绝计分的函数，要在结果类型后写 raise Refusal。',
    ])
    expect(await wordsFor(`fn part() -> Decimal { dec("1") }\n${whole}`)).toEqual([
      '函数 part 没有用到。',
    ])
    expect(await wordsFor(whole.slice(0, -2))).toEqual(
      expect.arrayContaining(['公式没有写完，可能缺少大括号或括号。']),
    )
    expect(
      await wordsFor('fn score(given : Input) -> Decimal raise Refusal { given.rate }\n'),
    ).toEqual(['参数“获奖级别”没有用到。', '参数“times”没有用到。'])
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
