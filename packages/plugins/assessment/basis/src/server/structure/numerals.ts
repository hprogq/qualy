// Numbers at the beginning of a line, in every way people write them.
//
// What a number looks like is a fact about writing; which of them number the
// parts of a text is not decided here, and neither is what stands around
// them. A letter and a roman numeral may look the same, so a line can have
// several readings, and what comes after it says which was meant.

export type NumeralKind =
  | 'digit'
  | 'han'
  /** one sign that is a number and nothing else: ③, ⅳ */
  | 'sign'
  | 'roman'
  /** a letter of an alphabet, counted in its order */
  | 'letter'

export interface Numeral {
  readonly kind: NumeralKind
  /** what tells it from others of its kind: large letters from small ones, one alphabet from another */
  readonly style: string
  /** one number, or several with points between them: 3, 3.2 */
  readonly path: readonly number[]
  readonly length: number
}

const HAN_DIGITS: Readonly<Record<string, number>> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}
const HAN_UNITS: Readonly<Record<string, number>> = { 十: 10, 百: 100 }

/** 十五, 二十, 一百零三, and digits one after another: 二〇 */
export const hanNumber = (said: string): number | null => {
  const letters = [...said]
  if (letters.length === 0) return null
  if (letters.every((letter) => letter in HAN_DIGITS)) {
    return letters.reduce((sum, letter) => sum * 10 + HAN_DIGITS[letter]!, 0)
  }
  let total = 0
  let digit: number | null = null
  let unit = 1_000
  for (const letter of letters) {
    const step = HAN_UNITS[letter]
    if (step === undefined) {
      // 三三十 is no number
      if (digit !== null && digit !== 0) return null
      digit = HAN_DIGITS[letter]!
    } else {
      if (step >= unit) return null
      unit = step
      total += (digit === null || digit === 0 ? 1 : digit) * step
      digit = null
    }
  }
  return total + (digit ?? 0)
}

const ROMAN: Readonly<Record<string, number>> = { i: 1, v: 5, x: 10, l: 50, c: 100 }

export const romanNumber = (said: string): number | null => {
  const values = [...said.toLowerCase()].map((letter) => ROMAN[letter] ?? 0)
  const total = values.reduce(
    (sum, value, at) => sum + (value < (values[at + 1] ?? 0) ? -value : value),
    0,
  )
  return total > 0 && romanOf(total) === said.toLowerCase() ? total : null
}

const romanOf = (value: number): string => {
  const steps: readonly (readonly [number, string])[] = [
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ]
  let left = value
  let said = ''
  for (const [step, letters] of steps) {
    while (left >= step) {
      said += letters
      left -= step
    }
  }
  return said
}

/** signs that are numbers: in a ring, a bracket, with a point of their own, or roman */
const RINGED: readonly (readonly [number, number, number])[] = [
  [0x2460, 0x2473, 1],
  [0x2474, 0x2487, 1],
  [0x2488, 0x249b, 1],
  [0x2776, 0x277f, 1],
  [0x2780, 0x2789, 1],
  [0x278a, 0x2793, 1],
  [0x3251, 0x325f, 21],
  [0x32b1, 0x32bf, 36],
  [0x3220, 0x3229, 1],
  [0x3280, 0x3289, 1],
  [0x2160, 0x216b, 1],
  [0x2170, 0x217b, 1],
]

const signAt = (letter: string): { readonly value: number; readonly style: string } | null => {
  const code = letter.codePointAt(0) ?? 0
  const run = RINGED.find(([from, to]) => code >= from && code <= to)
  // twenty-one in a ring is another run of signs and the same list
  return run === undefined
    ? null
    : { value: code - run[0] + run[2], style: run[2] > 1 ? '2460' : run[0].toString(16) }
}

/**
 * Letters as people count with them. Where some are left out of a list by
 * custom they are left out here; where a script is counted in two orders,
 * both are here.
 */
const ALPHABETS: readonly string[] = [
  'abcdefghijklmnopqrstuvwxyz',
  'абвгдежзиклмнопрстуфхцчшщэюя',
  'αβγδεζηθικλμνξοπρστυφχψω',
  '가나다라마바사아자차카타파하',
  'アイウエオカキクケコサシスセソタチツテトナニヌネノ',
  'イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセス',
  'กขคงจฉชซฌญฎฏฐฑฒณดตถทธน',
  '甲乙丙丁戊己庚辛壬癸',
  'ابجدهوزحطي',
  'אבגדהוזחטי',
]

const digits = (said: string) =>
  said.replace(/[０-９]/gu, (digit) => String.fromCodePoint(digit.codePointAt(0)! - 0xfee0))

const caseOf = (letters: string) => (letters === letters.toLowerCase() ? 'a' : 'A')

/** a list of things is not numbered into the thousands, and a year is not a number of a part */
const MOST = 999

/** every reading of the number that begins `text`, if one does */
export const numeralsAt = (text: string): readonly Numeral[] => {
  const found: Numeral[] = []
  const plain = digits(text)

  const path = /^\d{1,3}(?:[.．]\d{1,3}){0,5}(?![\d０-９])/u.exec(plain)?.[0]
  if (path !== undefined) {
    const numbers = path.split(/[.．]/u).map(Number)
    if (numbers.every((one) => one <= MOST)) {
      // 2.0 is the second part itself, before its 2.1
      const whole = numbers.findLastIndex((one) => one !== 0)
      const said = whole === -1 ? numbers : numbers.slice(0, whole + 1)
      found.push({ kind: 'digit', style: '', path: said, length: path.length })
    }
  }

  const han = /^[零〇一二三四五六七八九十百]{1,6}/u.exec(plain)?.[0]
  if (han !== undefined) {
    const value = hanNumber(han)
    if (value !== null && value > 0 && value <= MOST) {
      found.push({ kind: 'han', style: '', path: [value], length: han.length })
    }
  }

  const [first = '', second = ''] = text
  const sign = signAt(first)
  if (sign !== null) {
    found.push({ kind: 'sign', style: sign.style, path: [sign.value], length: first.length })
  }

  const letters = /^(?:[A-Z]{1,6}|[a-z]{1,6})(?![A-Za-z])/.exec(plain)?.[0]
  const roman = letters === undefined ? null : romanNumber(letters)
  if (letters !== undefined && roman !== null) {
    found.push({ kind: 'roman', style: caseOf(letters), path: [roman], length: letters.length })
  }
  // a letter among others is part of a word
  if (first !== '' && !/[\p{L}\p{M}\p{N}]/u.test(second)) {
    const small = first.toLowerCase()
    for (const [n, alphabet] of ALPHABETS.entries()) {
      const at = [...alphabet].indexOf(small)
      if (at === -1) continue
      const style = `${String(n)}${caseOf(first)}`
      found.push({ kind: 'letter', style, path: [at + 1], length: first.length })
    }
  }
  return found
}
