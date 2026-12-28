import type { Term } from '../api.ts'
import * as m from '#messages'

// The terms somebody is asked to agree to, each under what it says something
// about. The first word of a key says what kind of term it is.

const GROUPS = [
  ['purpose', m.terms_purpose],
  ['data', m.terms_data],
  ['destination', m.terms_receivers],
  ['retention', m.terms_kept],
  ['basis', m.terms_basis],
] as const

export interface TermGroup {
  readonly name: string
  readonly lines: readonly string[]
}

const kindOf = ({ key }: Term) => key.slice(0, key.indexOf(':'))

export const termGroups = (terms: readonly Term[]): readonly TermGroup[] =>
  GROUPS.map(([kind, name]) => ({
    name: name(),
    lines: terms.filter((term) => kindOf(term) === kind).map(({ label }) => label),
  })).filter(({ lines }) => lines.length > 0)
