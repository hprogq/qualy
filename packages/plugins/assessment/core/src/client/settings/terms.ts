import {
  DEFAULT_RESPONSE_TERMS,
  MAX_RESPONSE_DAYS,
  type ResponseTerms,
} from '../../review/terms.ts'
import * as m from '#messages'

// Changing how long somebody may be given: three numbers that stay in order,
// so moving one past another takes that one along.

export type TermName = keyof ResponseTerms

/** as far as each may go without the other end of it moving */
export const limitsOf = (
  terms: ResponseTerms,
  name: TermName,
): { readonly min: number; readonly max: number } => {
  switch (name) {
    case 'min':
      return { min: 1, max: terms.max }
    case 'max':
      return { min: terms.min, max: MAX_RESPONSE_DAYS }
    case 'preset':
      return { min: terms.min, max: terms.max }
  }
}

export const withTerm = (terms: ResponseTerms, name: TermName, days: number): ResponseTerms => {
  const next = { ...terms, [name]: days }
  // the usual one stays between the two that bound it
  return { ...next, preset: Math.min(next.max, Math.max(next.min, next.preset)) }
}

/** the whole of it in words, as the record of a change says it */
export const termsWords = (terms: ResponseTerms | null): string =>
  terms === null ? m.settings_termsOff() : m.settings_termsWords(terms)

/** the bounds alone, for the line in the contents */
export const termsFigure = (terms: ResponseTerms | null): string =>
  terms === null
    ? m.settings_termsOff()
    : terms.min === terms.max
      ? m.deadline_days({ count: terms.min })
      : m.settings_termsSpan(terms)

/** what turning deadlines on starts from: what was there, or what a fresh round has */
export const termsToStartWith = (saved: ResponseTerms | null): ResponseTerms =>
  saved ?? DEFAULT_RESPONSE_TERMS
