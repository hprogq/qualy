import { numbersKept } from '@qualy/web-table/numbers'
import { MAX_NUMBERS_LISTED, MAX_NUMBERS_TEXT } from '../../api/limits.ts'

/** the numbers of a list as the address of a page has room for them */
export const numbersListed = (numbers: readonly string[]): readonly string[] =>
  numbersKept(numbers, { most: MAX_NUMBERS_LISTED, letters: MAX_NUMBERS_TEXT })
