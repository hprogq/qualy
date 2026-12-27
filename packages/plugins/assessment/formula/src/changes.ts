import { inputOrder } from '@qualy/value-schema'
import type { FormulaContent } from './content.ts'
import { canonicalJson } from './canonical.ts'
import { lineDiff } from './line-diff.ts'

// What one state of a formula changes in another, counted: for the line a
// history has for a save, for the dialog that publishes, for a proposal. The
// server and the page count the same way.

export interface Tally {
  readonly added: number
  readonly changed: number
  readonly removed: number
}

export interface FormulaChanges {
  /** how many places of the source differ; the lines of one stand together */
  readonly code: number
  readonly parameters: Tally
  /** the ones both have come in another order */
  readonly parametersMoved: boolean
  readonly examples: Tally
}

type Compared = Pick<FormulaContent, 'source' | 'parameters'> & {
  readonly examples: readonly {
    readonly name: string
    readonly input: unknown
    readonly expected: string
  }[]
}

const same = (one: unknown, other: unknown) => canonicalJson(one) === canonicalJson(other)

const placesOf = (before: string, after: string): number => {
  if (before === after) return 0
  const lines = lineDiff(before, after)
  // too long to compare line by line, and known to differ
  if (lines === null) return 1
  return lines.filter(
    ({ kind }, at) => kind !== 'same' && (at === 0 || lines[at - 1]!.kind === 'same'),
  ).length
}

/**
 * Examples go by their names, and two of one name by their order: the pairs of
 * a set that was and the one that took its place, and what has no other half.
 */
export const pairedExamples = <Example extends { readonly name: string }>(
  before: readonly Example[],
  after: readonly Example[],
): readonly { readonly before: Example | null; readonly after: Example | null }[] => {
  const left = [...after]
  const pairs = before.map((one) => {
    const at = left.findIndex(({ name }) => name === one.name)
    return { before: one, after: at < 0 ? null : left.splice(at, 1)[0]! }
  })
  return [...pairs, ...left.map((one) => ({ before: null, after: one }))]
}

const tallied = <T>(
  pairs: readonly { readonly before: T | null; readonly after: T | null }[],
): Tally => ({
  added: pairs.filter(({ before }) => before === null).length,
  removed: pairs.filter(({ after }) => after === null).length,
  changed: pairs.filter(
    ({ before, after }) => before !== null && after !== null && !same(before, after),
  ).length,
})

export const formulaChanges = (before: Compared, after: Compared): FormulaChanges => {
  const was = inputOrder(before.parameters)
  const now = inputOrder(after.parameters)
  const schemaOf = ({ parameters }: Compared, name: string) =>
    Object.hasOwn(parameters.properties, name) ? parameters.properties[name]! : null
  const names = [...new Set([...was, ...now])]
  return {
    code: placesOf(before.source, after.source),
    parameters: tallied(
      names.map((name) => ({ before: schemaOf(before, name), after: schemaOf(after, name) })),
    ),
    parametersMoved: !same(
      was.filter((name) => now.includes(name)),
      now.filter((name) => was.includes(name)),
    ),
    examples: tallied(pairedExamples(before.examples, after.examples)),
  }
}

const isNone = ({ added, changed, removed }: Tally): boolean => added + changed + removed === 0

export const nothingChanged = (changes: FormulaChanges): boolean =>
  changes.code === 0 &&
  !changes.parametersMoved &&
  isNone(changes.parameters) &&
  isNone(changes.examples)
