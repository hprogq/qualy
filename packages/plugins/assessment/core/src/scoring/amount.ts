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
