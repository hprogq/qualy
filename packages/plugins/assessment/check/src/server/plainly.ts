import type { NamedRule } from './claim-words.ts'
import type { Sheet } from './sheets.ts'

// A question has the rules, the rows of a list and the opinions it is about
// by short names, and a model writes them into its sentences now and then.
// Whoever reads such a sentence at the desk has never seen those names.

/** what something is called, by the name a question has it by */
export type Called = ReadonlyMap<string, string>

/** a letter and a number standing by themselves, and the room left around them */
const NAMES = /[ \u3000]*(?<![A-Za-z0-9-])([A-Z]\d{1,3})(?![A-Za-z0-9-])[ \u3000]*/g

/** the value a row of a list begins with, which is its name */
const rowName = (text: string): string => /^[^:]*: (.*?)(?:; |$)/.exec(text)?.[1] ?? text

const ruleName = ({ basis }: NamedRule): string => {
  if (basis === null) return '评分依据'
  if (basis.kind === 'entry') return `“${rowName(basis.text)}”`
  if (basis.kind === 'clause') return basis.name ?? '相关条款'
  return '审核要点'
}

/** the names of the rules a question went out with; one the material has as well is the material's */
export const calledIn = (rules: readonly NamedRule[], sheets: readonly Sheet[]): Called =>
  new Map(
    rules
      .filter(
        ({ name }) => !sheets.some(({ lines }) => lines.some(({ text }) => text.includes(name))),
      )
      .map((rule) => [rule.name, ruleName(rule)]),
  )

/** a sentence as somebody reads it who was told none of those names */
export const plainly = (words: string, called: Called): string =>
  words.replace(NAMES, (whole, name: string) => called.get(name) ?? whole)
