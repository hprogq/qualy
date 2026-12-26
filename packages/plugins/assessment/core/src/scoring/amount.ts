import {
  compareDecimal,
  fractionalDigits,
  isDecimalString,
  parseDecimal,
} from '@qualy/value-schema'
import { SCORE_AMOUNT_BOUND, SCORE_AMOUNT_MAX_SCALE } from '@qualy/value-schema/score'

/**
 * Whether these words are an amount a question may give.
 *
 * Four decimal places because the engine's fixed point is 1e-4; the display
 * quantum (two places) is a rule about lines, not about configuration. The
 * grammar is the value layer's own - which rejects a leading zero. Accepting
 * `"03.00"` here would let a question be saved whose only possible answer
 * the frozen output schema then refuses, and the failure would surface on a
 * participant's results page rather than on the form that caused it.
 *
 * Read on both sides: the server when a configuration is saved, the browser
 * while one is typed.
 */
export const isAmount = (value: string): boolean => {
  const parts = parseDecimal(value)
  return (
    parts !== null &&
    isDecimalString(value) &&
    fractionalDigits(parts) <= SCORE_AMOUNT_MAX_SCALE &&
    compareDecimal(parts, parseDecimal(`-${SCORE_AMOUNT_BOUND}`)!) >= 0 &&
    compareDecimal(parts, parseDecimal(SCORE_AMOUNT_BOUND)!) <= 0
  )
}

/**
 * A decimal string as the engine's own integer, scaled by 1e4.
 *
 * The only way amounts are ever compared or added: parsing to a float here
 * would quietly open a second arithmetic besides the engine's, and the two
 * would eventually disagree in front of a student.
 */
export const scaledAmount = (value: string): bigint => {
  const match = /^(-?)(\d{1,8})(?:\.(\d{1,4}))?$/.exec(value)
  if (!match) throw new Error(`not a decimal amount: ${value}`)
  const sign = match[1] === '-' ? -1n : 1n
  const whole = BigInt(match[2]!)
  const fraction = BigInt((match[3] ?? '').padEnd(4, '0') || '0')
  return sign * (whole * 10000n + fraction)
}

/**
 * A scaled integer back as canonical text: at least two decimal places, and
 * exactly as many more as the amount actually carries. `30000n` is `"3.00"`
 * on every machine, every time - string equality is amount equality.
 */
export const formatAmount = (value: bigint): string => {
  const sign = value < 0n ? '-' : ''
  const magnitude = value < 0n ? -value : value
  const whole = magnitude / 10000n
  const fraction = (magnitude % 10000n)
    .toString()
    .padStart(4, '0')
    .replace(/0{1,2}$/, '')
  return `${sign}${whole}.${fraction.padEnd(2, '0')}`
}
