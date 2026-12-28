import { allOf, childOf, type Element } from './xml.ts'

// The numbers a text document counts and does not write down.
//
// "Article 7" is often no words of the file at all: the paragraph says it is
// of the second level of a list, the list says how that level is written, and
// whoever opens the file counts. Without counting along, a rule loses the
// name everybody calls it by.

export interface Level {
  readonly start: number
  readonly format: string
  /** with `%1` for the number of the first level, and so on */
  readonly text: string
  /** whether it goes on counting where the level above begins anew */
  readonly goesOn: boolean
}

export interface Numbered {
  readonly list: string
  readonly level: number
}

const valueOf = (element: Element | undefined, name: string): string | undefined =>
  childOf(element, name)?.attributes['w:val']

/** what a paragraph or a style says of its number; `0` says there is none, whatever the style has */
export const numberedOf = (properties: Element | undefined): Numbered | undefined => {
  const number = childOf(properties, 'w:numPr')
  const list = valueOf(number, 'w:numId')
  return list === undefined ? undefined : { list, level: Number(valueOf(number, 'w:ilvl') ?? 0) }
}

const DIGITS = '零一二三四五六七八九'

export const chinese = (value: number): string => {
  if (value < 10) return DIGITS[value]!
  if (value < 20) return `十${value % 10 ? DIGITS[value % 10]! : ''}`
  if (value < 100)
    return `${DIGITS[Math.floor(value / 10)]!}十${value % 10 ? DIGITS[value % 10]! : ''}`
  if (value >= 1000) return String(value)
  const rest = value % 100
  return (
    `${DIGITS[Math.floor(value / 100)]!}百` +
    (rest === 0
      ? ''
      : rest < 10
        ? `零${DIGITS[rest]!}`
        : rest < 20
          ? `一${chinese(rest)}`
          : chinese(rest))
  )
}

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
]

const roman = (value: number): string => {
  let left = value
  let written = ''
  for (const [worth, letters] of ROMAN) {
    while (left >= worth) {
      written += letters
      left -= worth
    }
  }
  return written
}

/** a to z, then aa to zz: the letter again, once more for every time round */
const letters = (value: number, first: number): string =>
  String.fromCharCode(first + ((value - 1) % 26)).repeat(Math.ceil(value / 26))

const circled = (value: number): string =>
  value >= 1 && value <= 20 ? String.fromCodePoint(0x245f + value) : String(value)

/** as the formats are called in the standard; one that is not here is written in figures */
const WRITTEN: Readonly<Record<string, (value: number) => string>> = {
  chineseCounting: chinese,
  chineseCountingThousand: chinese,
  taiwaneseCounting: chinese,
  taiwaneseCountingThousand: chinese,
  japaneseCounting: chinese,
  ideographDigital: (value) => [...String(value)].map((digit) => DIGITS[Number(digit)]!).join(''),
  ideographTraditional: (value) => '甲乙丙丁戊己庚辛壬癸'[value - 1] ?? String(value),
  ideographZodiac: (value) => '子丑寅卯辰巳午未申酉戌亥'[value - 1] ?? String(value),
  decimalEnclosedCircle: circled,
  decimalEnclosedCircleChinese: circled,
  decimalZero: (value) => String(value).padStart(2, '0'),
  lowerLetter: (value) => letters(value, 97),
  upperLetter: (value) => letters(value, 65),
  lowerRoman: (value) => roman(value).toLowerCase(),
  upperRoman: roman,
  bullet: () => '',
  none: () => '',
}

/** a number the way a format of the standard has it */
export const written = (format: string, value: number): string => (WRITTEN[format] ?? String)(value)

export class Numbering {
  readonly #levels = new Map<string, readonly Level[]>()
  /** lists made from one pattern count together */
  readonly #patterns = new Map<string, string>()
  readonly #counts = new Map<string, number[]>()

  constructor(part: readonly Element[]) {
    for (const pattern of allOf(part, 'w:abstractNum')) {
      this.#levels.set(
        pattern.attributes['w:abstractNumId'] ?? '',
        allOf([pattern], 'w:lvl').map((level) => ({
          start: Number(valueOf(level, 'w:start') ?? 1),
          format: valueOf(level, 'w:numFmt') ?? 'decimal',
          text: valueOf(level, 'w:lvlText') ?? '',
          goesOn: valueOf(level, 'w:lvlRestart') === '0',
        })),
      )
    }
    for (const list of allOf(part, 'w:num')) {
      this.#patterns.set(list.attributes['w:numId'] ?? '', valueOf(list, 'w:abstractNumId') ?? '')
    }
  }

  /** the number of the next paragraph of that list and level, as it is written */
  next({ list, level }: Numbered): string {
    const pattern = this.#patterns.get(list) ?? ''
    const levels = this.#levels.get(pattern)
    const own = levels?.[level]
    if (!levels || !own) return ''
    const counts = this.#counts.get(pattern) ?? levels.map(({ start }) => start - 1)
    this.#counts.set(pattern, counts)
    counts[level]! += 1
    for (let below = level + 1; below < levels.length; below++) {
      if (!levels[below]!.goesOn) counts[below] = levels[below]!.start - 1
    }
    return own.text.replace(/%(\d)/g, (_, digit: string) => {
      const at = Number(digit) - 1
      const { format, start } = levels[at] ?? own
      // a level nobody has counted yet stands at its first
      const value = Math.max(counts[at] ?? start, start)
      return written(format, value)
    })
  }
}
