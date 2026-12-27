import { numbersKept } from '@qualy/web-table/numbers'
import { MAX_NUMBERS_LISTED, MAX_NUMBERS_TEXT } from '../../../api/people.ts'

// The numbers somebody has a list of, as they are written into the field that
// takes them and into the address of the list they find.

const BETWEEN = /[\s,，;；、|]+/

/** the numbers written into a field that asks for nothing else, one alone among them */
export const numbersWritten = (text: string): readonly string[] => [
  ...new Set(text.split(BETWEEN).filter((one) => one !== '')),
]
/** as many of them as the list can be asked for at once */
export const numbersListed = (numbers: readonly string[]): readonly string[] =>
  numbersKept(numbers, { most: MAX_NUMBERS_LISTED, letters: MAX_NUMBERS_TEXT })
