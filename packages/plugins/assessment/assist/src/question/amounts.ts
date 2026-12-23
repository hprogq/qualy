import { canonicalDecimal } from '@qualy/value-schema'

// Whether an amount stands in the words a question was made from.
//
// Nothing here proves an amount right: "2.5 分" may be said of something
// else. It finds the ones nobody said at all - worked out, misread or made
// up - so that a person looks at those and not at every cell of a table.

const UNITS: Readonly<Record<string, number>> = {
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
const DIGIT = `[${Object.keys(UNITS).join('')}]`

/** 一, 十二, 三十, 二十五: the numbers rules write out, up to 99 */
const wholeOf = (words: string): number | undefined => {
  if (words.length === 1 && words !== '十') return UNITS[words]
  const [tens, ones, rest] = words.split('十')
  if (ones === undefined || rest !== undefined || tens!.length > 1 || ones.length > 1)
    return undefined
  return (tens === '' ? 1 : UNITS[tens!]!) * 10 + (ones === '' ? 0 : UNITS[ones]!)
}

/** what is counted rather than given: "5 次", "第 3 名", "50%" are not amounts */
const COUNTED =
  /^\s*(?:%|‰|个|次|人|名|项|篇|件|场|条|款|章|届|位|组|队|本|门|倍|天|日|周|月|年|小时|分钟|学期|学年|毫升|元|级|等|及|以)/

const WRITTEN = new RegExp(
  `(?:(${DIGIT}?十${DIGIT}?|${DIGIT})(?:点(${DIGIT}+))?|(半))(?:个)?\\s*分(?!之|钟|数)(半)?`,
  'gu',
)

/** every amount that can be read off a text, in canonical form and without its sign */
const amountsIn = (text: string): ReadonlySet<string> => {
  const found = new Set<string>()
  const add = (amount: string | null) => amount !== null && found.add(amount)
  const plain = text.normalize('NFKC')
  for (const { 0: digits, index } of plain.matchAll(/\d+(?:\.\d+)?/g)) {
    if (COUNTED.test(plain.slice(index + digits.length))) continue
    add(canonicalDecimal(digits.replace(/^0+(?=\d)/, '')))
  }
  for (const [, whole, decimals, half, andHalf] of plain.matchAll(WRITTEN)) {
    if (half) {
      add('0.5')
      continue
    }
    const units = wholeOf(whole!)
    if (units === undefined) continue
    const behind =
      decimals === undefined ? '' : `.${[...decimals].map((one) => UNITS[one]).join('')}`
    add(canonicalDecimal(`${units}${andHalf ? '.5' : behind}`))
  }
  return found
}

/**
 * The amounts that stand in none of these words, each once. What takes
 * points away is written with a sign or with a word, so signs are passed
 * over; nothing at all is said in so many ways that it is not looked for.
 */
export const unsaidAmounts = (
  amounts: readonly string[],
  passages: readonly string[],
): readonly string[] => {
  const said = new Set(passages.flatMap((passage) => [...amountsIn(passage)]))
  return [...new Set(amounts.map((amount) => canonicalDecimal(amount) ?? amount))].filter(
    (amount) => amount !== '0' && !said.has(amount.replace(/^-/, '')),
  )
}
