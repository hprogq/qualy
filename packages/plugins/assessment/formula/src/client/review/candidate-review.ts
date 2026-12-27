import { inputOrder, type NormalizedInputSchema } from '@qualy/value-schema'
import { pairedExamples } from '../../changes.ts'
import type { FormulaProposal, ProposedExample } from '../../surfaces.ts'
import { canonicalJson } from '../draft/content.ts'

// A proposal's examples, as its author settles them.
//
// A proposal says what the examples would be. Held against the ones there are,
// that is one line for each it changes, drops or adds, and every such line is
// a choice of three: accept it, reject it, or write the example oneself. Every
// line starts out accepted. What is tried and what is saved both follow from
// that one set of choices, so they cannot come apart.

/** `custom`: the author wrote the example themselves, in place of either side */
export type Decision = 'accepted' | 'rejected' | 'custom'

export interface ReviewRow {
  readonly key: string
  /** `keep`: there is nothing to decide about it */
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
   * What the author wrote for a row themselves. It is kept while another
   * choice is made, so that going back to it finds it as it was left.
   */
  readonly edits: Readonly<Record<string, ProposedExample>>
}

export const UNTOUCHED: ReviewChoices = { decisions: {}, edits: {} }

const same = (one: unknown, other: unknown) => canonicalJson(one) === canonicalJson(other)

/**
 * An example of the formula as the proposed parameters have it: it says
 * nothing any more of one that goes, and of one that comes what the proposal
 * says. That much no example can be asked about.
 */
const followed = (
  before: ProposedExample,
  after: ProposedExample | null,
  parameters: { readonly was: NormalizedInputSchema; readonly now: NormalizedInputSchema },
): ProposedExample => ({
  ...before,
  input: Object.fromEntries(
    inputOrder(parameters.now).flatMap((name) => {
      const from = Object.hasOwn(parameters.was.properties, name) ? before : after
      return from !== null && Object.hasOwn(from.input, name)
        ? [[name, from.input[name]] as const]
        : []
    }),
  ),
})

const RANK = { change: 0, remove: 1, add: 2, keep: 3 } as const

/** what there is to decide first, each example of the formula beside the one of its name */
export const rowsOf = ({
  base,
  formula,
}: Pick<FormulaProposal, 'base' | 'formula'>): readonly ReviewRow[] => {
  const parameters = { was: base.parameters, now: formula.parameters }
  return pairedExamples(base.examples, formula.examples)
    .map((pair, index): ReviewRow => {
      const { after } = pair
      const key = `e${String(index)}`
      if (pair.before === null) return { key, kind: 'add', before: null, after }
      const before = followed(pair.before, after, parameters)
      return {
        key,
        kind: after === null ? 'remove' : same(before, after) ? 'keep' : 'change',
        before,
        after,
      }
    })
    .toSorted((one, other) => RANK[one.kind] - RANK[other.kind])
}

/** how a row stands; null for one there is nothing to decide about */
export const choiceOf = (row: ReviewRow, choices: ReviewChoices): Decision | null => {
  if (row.kind === 'keep') return null
  const decision = choices.decisions[row.key] ?? 'accepted'
  return decision === 'custom' && !(row.key in choices.edits) ? 'accepted' : decision
}

/** the example a row comes to, or null where it is not part of the set */
export const shownOf = (row: ReviewRow, choices: ReviewChoices): ProposedExample | null => {
  switch (choiceOf(row, choices)) {
    case 'custom':
      return choices.edits[row.key]!
    case 'rejected':
      return row.before
    default:
      return row.after
  }
}

/** the examples the draft would have if the proposal were saved now, in the order it has them */
export const takenExamples = (
  rows: readonly ReviewRow[],
  choices: ReviewChoices,
): readonly ProposedExample[] =>
  rows
    .toSorted((one, other) => Number(one.key.slice(1)) - Number(other.key.slice(1)))
    .flatMap((row) => shownOf(row, choices) ?? [])

/** another decision about one row; what is written for it begins with what it comes to now */
export const decided = (
  choices: ReviewChoices,
  row: ReviewRow,
  decision: Decision,
): ReviewChoices => ({
  decisions: { ...choices.decisions, [row.key]: decision },
  edits:
    decision !== 'custom' || row.key in choices.edits
      ? choices.edits
      : { ...choices.edits, [row.key]: (shownOf(row, choices) ?? row.after ?? row.before)! },
})

/** one decision about all there is to decide */
export const allDecided = (
  choices: ReviewChoices,
  rows: readonly ReviewRow[],
  decision: 'accepted' | 'rejected',
): ReviewChoices => ({
  ...choices,
  decisions: Object.fromEntries(
    rows.flatMap(({ key, kind }) => (kind === 'keep' ? [] : [[key, decision] as const])),
  ),
})

/** what the author writes for a row themselves */
export const written = (
  choices: ReviewChoices,
  key: string,
  example: ProposedExample,
): ReviewChoices => ({
  decisions: { ...choices.decisions, [key]: 'custom' },
  edits: { ...choices.edits, [key]: example },
})
