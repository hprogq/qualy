import { MAX_NUMBERS_LISTED, MAX_NUMBERS_TEXT } from '../../api/limits.ts'

// A list of numbers somebody pasted: out of a spreadsheet, one to a line, or
// with the names beside them.

/** one number, as an organization writes them: letters and digits, with a digit somewhere in it */
const NUMBER = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9._/-]{1,63}$/
const BETWEEN = /[\s,，;；、|]+/

/**
 * The numbers in what was pasted, or none where it is no list of them: one
 * alone is looked for like any other words, and so is whatever has words in it
 * and no more than one number.
 */
export const numbersIn = (text: string): readonly string[] => {
  const numbers = [...new Set(text.split(BETWEEN).filter((one) => NUMBER.test(one)))]
  return numbers.length > 1 ? numbers : []
}

/** as many of them as an address has room for, the first of them first */
export const numbersKept = (numbers: readonly string[]): readonly string[] => {
  const kept: string[] = []
  let long = 0
  for (const number of new Set(numbers)) {
    if (number === '' || number.length > 64) continue
    long += number.length + 1
    if (kept.length === MAX_NUMBERS_LISTED || long > MAX_NUMBERS_TEXT) break
    kept.push(number)
  }
  return kept
}
