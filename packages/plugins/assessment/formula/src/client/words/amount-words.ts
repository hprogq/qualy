import { canonicalDecimal } from '@qualy/value-schema'

/**
 * An amount as points are read on every page: two places and a true minus
 * sign. A formula may come to more places than two, and here, where it is
 * written, all of them are seen. What is no amount is left as it was typed.
 */
export const amountWords = (amount: string): string => {
  const canonical = canonicalDecimal(amount)
  if (canonical === null) return amount
  const [whole, places = ''] = canonical.split('.')
  const said = `${whole}.${places.padEnd(2, '0')}`
  return said.startsWith('-') ? `−${said.slice(1)}` : said
}

/** the same where it is written in: with the minus sign there is a key for */
export const amountTyped = (amount: string): string => amountWords(amount).replace('−', '-')
