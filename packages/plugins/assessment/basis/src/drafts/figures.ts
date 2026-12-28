// The numbers a text gives, however they are written.
//
// Whoever puts something in other words may leave a word out and nobody is
// the worse for it; a number that is not the one that was said is a mistake
// somebody will be judged by. So a draft's numbers are looked for in what it
// was drafted from, and one that is not there is pointed out.

const DIGITS: Readonly<Record<string, number>> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}
const UNITS: Readonly<Record<string, number>> = {
  十: 10,
  百: 100,
  千: 1_000,
  万: 10_000,
  亿: 100_000_000,
}

/** 三万五千, 一百零五, 二〇二五 and 三点五 */
const hanValue = (said: string): number => {
  const [whole = '', part] = said.split('点')
  const letters = [...whole]
  const fraction = part === undefined ? 0 : Number(`0.${[...part].map((d) => DIGITS[d]).join('')}`)
  if (letters.every((letter) => letter in DIGITS)) {
    return Number(letters.map((letter) => DIGITS[letter]).join('')) + fraction
  }
  let [total, section, digit] = [0, 0, 0]
  for (const letter of letters) {
    const unit = UNITS[letter]
    if (unit === undefined) digit = DIGITS[letter]!
    else if (unit >= 10_000) {
      total = (total + section + digit) * unit
      ;[section, digit] = [0, 0]
    } else {
      section += (digit === 0 ? 1 : digit) * unit
      digit = 0
    }
  }
  return total + section + digit + fraction
}

const WRITTEN =
  /(\d+(?:\.\d+)?)([十百千万亿]?)|([零〇一二两三四五六七八九十百千万亿]+(?:点[零〇一二三四五六七八九]+)?)/gu

/** every number a text gives, as its value */
export const figuresOf = (text: string): ReadonlySet<number> => {
  const plain = text.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/gu, '$1')
  const found = new Set<number>()
  for (const [, digits, unit, han] of plain.matchAll(WRITTEN)) {
    if (han !== undefined) found.add(hanValue(han))
    else if (digits !== undefined) {
      found.add(Number(digits))
      if (unit) found.add(Number(digits) * UNITS[unit]!)
    }
  }
  if (/半/u.test(plain)) found.add(0.5)
  return found
}

/**
 * The numbers of a text that are in none of what it was drafted from. One is
 * left out: it is part of too many words to say anything.
 */
export const strangeFigures = (text: string, sources: readonly string[]): readonly number[] => {
  const known = new Set(sources.flatMap((source) => [...figuresOf(source)]))
  return [...figuresOf(text)].filter((value) => value !== 1 && value !== 0.5 && !known.has(value))
}
