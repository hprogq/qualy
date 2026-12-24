import { kindOf, type NormalizedInputSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import type { FormulaProposal, ProposedExample } from '../../surfaces.ts'
import { canonicalJson } from '../draft/content.ts'

// A proposal's examples, as its author settles them.
//
// A proposal says what the examples would be. Held against the ones there are,
// that is one line for each it changes, drops or adds, and every such line is
// a choice of three: accept it, reject it, or write the example oneself. Every
// line starts out accepted, and an example the proposal leaves alone is still
// its author's to rewrite or take out. What is tried and what is saved both
// follow from that one set of choices, so they cannot come apart.

/** `custom`: the author wrote the example themselves, in place of either side */
export type Decision = 'accepted' | 'rejected' | 'custom'

export interface ReviewRow {
  readonly key: string
  /** `keep`: the proposal leaves it as it is */
  readonly kind: 'keep' | 'change' | 'remove' | 'add'
  /** the example as the formula has it; null for one the proposal adds */
  readonly before: ProposedExample | null
  /** as the proposal would have it; null for one it drops */
  readonly after: ProposedExample | null
}

export interface ReviewChoices {
  /** by row; a line nobody touched is accepted */
  readonly decisions: Readonly<Record<string, Decision>>
  /**
   * What the author wrote for a row themselves: the example as they would
   * have it, or null where they take it out. It is kept while another choice
   * is made, so that going back to it finds it as it was left.
   */
  readonly edits: Readonly<Record<string, ProposedExample | null>>
}

export const UNTOUCHED: ReviewChoices = { decisions: {}, edits: {} }

const same = (one: unknown, other: unknown) => canonicalJson(one) === canonicalJson(other)

/** the formula's examples in their order, each beside the one of its name, then the new ones */
export const rowsOf = ({
  base,
  formula,
}: Pick<FormulaProposal, 'base' | 'formula'>): readonly ReviewRow[] => {
  const left = [...formula.examples]
  const rows = base.examples.map((before, index): ReviewRow => {
    const at = left.findIndex(({ name }) => name === before.name)
    const after = at < 0 ? null : left.splice(at, 1)[0]!
    return {
      key: `e${index}`,
      kind: after === null ? 'remove' : same(before, after) ? 'keep' : 'change',
      before,
      after,
    }
  })
  return [
    ...rows,
    ...left.map((after, index): ReviewRow => ({
      key: `a${index}`,
      kind: 'add',
      before: null,
      after,
    })),
  ]
}

/** how a row stands; null for one the proposal leaves alone and nobody touched */
export const choiceOf = (row: ReviewRow, choices: ReviewChoices): Decision | null => {
  const own = row.key in choices.edits
  if (row.kind === 'keep') return own ? 'custom' : null
  const decision = choices.decisions[row.key] ?? 'accepted'
  return decision === 'custom' && !own ? 'accepted' : decision
}

/** the example a row comes to, or null where it is not part of the set */
export const shownOf = (row: ReviewRow, choices: ReviewChoices): ProposedExample | null => {
  switch (choiceOf(row, choices)) {
    case 'custom':
      return choices.edits[row.key] ?? null
    case 'rejected':
      return row.before
    default:
      return row.after
  }
}

/** the examples the draft would have if the proposal were saved now */
export const takenExamples = (
  rows: readonly ReviewRow[],
  choices: ReviewChoices,
): readonly ProposedExample[] => rows.flatMap((row) => shownOf(row, choices) ?? [])

/** whether the author took anything but what was proposed */
export const isEdited = (rows: readonly ReviewRow[], choices: ReviewChoices): boolean =>
  rows.some((row) => ['rejected', 'custom'].includes(choiceOf(row, choices) ?? ''))

/** one parameter of an example that is given another value */
export interface InputChange {
  readonly parameter: string
  /** undefined: the example did not have it */
  readonly before: unknown
  /** undefined: it is taken away */
  readonly after: unknown
}

/** the parameters whose value differs between two inputs, in the second one's order */
export const inputChanges = (
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): readonly InputChange[] =>
  [...new Set([...Object.keys(after), ...Object.keys(before)])]
    .filter((parameter) => !same(before[parameter], after[parameter]))
    .map((parameter) => ({ parameter, before: before[parameter], after: after[parameter] }))

/**
 * Whether a change only rewrites text the proposed parameters no longer
 * take: every value it moves is text that stopped fitting, the example fits
 * once moved, and what it should come to stays. Such a change says nothing
 * new about the rule, and a line says so, so that the ones that do - another
 * option standing in, another amount - are the ones read closely.
 */
export const isFormatMove = (
  { kind, before, after }: ReviewRow,
  schema: NormalizedInputSchema,
): boolean => {
  if (kind !== 'change' || before === null || after === null) return false
  if (after.expected !== before.expected) return false
  const moved = inputChanges(before.input, after.input)
  if (moved.length === 0 || validateValue(schema, after.input).length > 0) return false
  // the parameters whose value the example held no longer fits
  const unfit = new Set(validateValue(schema, before.input).map(({ path }) => path.split('/')[1]))
  return moved.every(({ parameter: name, before: was, after: now }) => {
    const parameter = Object.hasOwn(schema.properties, name) ? schema.properties[name] : undefined
    return (
      parameter !== undefined &&
      kindOf(parameter) === 'text' &&
      typeof was === 'string' &&
      typeof now === 'string' &&
      unfit.has(name)
    )
  })
}
