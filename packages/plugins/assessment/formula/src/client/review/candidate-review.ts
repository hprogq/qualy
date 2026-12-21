import { kindOf, type NormalizedInputSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'

import type {
  FormulaEditorProposal,
  FormulaEditorReviewedExample,
  FormulaEditorTest,
} from '../../surfaces.ts'

// A proposal's examples, as its author settles them.
//
// A proposal says what it would do with each example the editor holds -
// leave it, change it, drop it - and which it would add. Nothing of that is
// the author's until they say so. Each example it touches is one choice of
// three: accept what the proposal says of it, reject it, or write the
// example themselves - and an example it leaves alone is still the author's
// to rewrite or take out. What is tried, what would go into the editor and
// what a neighbour is told all follow from that one set of choices, so the
// three cannot come apart.

/** the most examples a formula holds, and one evaluation runs */
export const MOST_EXAMPLES = 50

/** `custom`: the author wrote the example themselves, in place of either side */
export type Decision = 'pending' | 'accepted' | 'rejected' | 'custom'

export interface ReviewRow {
  readonly key: string
  /** `keep`: the proposal leaves it as it is */
  readonly kind: 'keep' | 'change' | 'remove' | 'add'
  /** which of the base's examples it is; null for one the proposal adds */
  readonly index: number | null
  readonly addedFrom?: number
  readonly original: FormulaEditorTest | null
  /** the example as the proposal would have it; null where it would drop it */
  readonly proposed: FormulaEditorTest | null
  /**
   * What rejecting what the proposal says of it leaves: what the author
   * settled the example on earlier in the exchange, or else the example as
   * the editor holds it. Null only for a fresh addition.
   */
  readonly kept: FormulaEditorTest | null
  readonly reason: string | null
  /** the author agreed to it before this review began */
  readonly settled: boolean
}

/**
 * Whether a row is only the author's earlier word on an example, the
 * proposal saying nothing new of it: taking it and leaving it come to the
 * same, so it is no choice, only theirs to rewrite.
 */
export const decidedEarlier = (row: ReviewRow): boolean =>
  row.settled && (row.kind === 'add' || (row.kind === 'change' && sameJson(row.proposed, row.kept)))

export interface ReviewChoices {
  /** by row, for the rows the proposal says something about */
  readonly decisions: Readonly<Record<string, Decision>>
  /**
   * What the author wrote for a row themselves: the example as they would
   * have it, or null where they take it out. It stands where the row's
   * choice is `custom` - for a row the proposal leaves alone, as soon as
   * there is one - and is kept while another choice is made, so that going
   * back to it finds it as it was left.
   */
  readonly edits: Readonly<Record<string, FormulaEditorTest | null>>
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** the rows of a proposal: the base's examples in their order, then the ones it adds */
export const rowsOf = (proposal: FormulaEditorProposal): readonly ReviewRow[] => {
  const said = new Map<
    number,
    Exclude<FormulaEditorProposal['examples'][number], { kind: 'add' }>
  >()
  for (const one of proposal.examples) {
    // the first word on an example is the one taken
    if (one.kind !== 'add' && !said.has(one.index)) said.set(one.index, one)
  }
  const rows: ReviewRow[] = proposal.base.tests.map((original, index) => {
    const one = said.get(index)
    const base = { key: `e${index}`, index, original, settled: one?.settled === true }
    if (one === undefined)
      return { ...base, kind: 'keep', proposed: original, kept: original, reason: null }
    const kept =
      one.was === undefined
        ? original
        : { name: one.was.name ?? original.name, input: one.was.input, expected: one.was.expected }
    if (one.kind === 'remove') {
      return { ...base, kind: 'remove', proposed: null, kept, reason: one.reason }
    }
    const proposed = {
      name: kept.name,
      input: one.input ?? original.input,
      expected: one.expected ?? original.expected,
    }
    // A change that changes nothing is no change. One back to what the editor
    // holds, over what the author settled on, changes their word, and stays.
    return sameJson(proposed, original) && sameJson(kept, original)
      ? { ...base, kind: 'keep', proposed: original, kept, reason: null, settled: false }
      : { ...base, kind: 'change', proposed, kept, reason: one.reason }
  })
  let added = 0
  for (const one of proposal.examples) {
    if (one.kind !== 'add') continue
    const proposed = { name: one.name, input: one.input, expected: one.expected }
    const kept =
      one.was === undefined
        ? one.settled
          ? proposed
          : null
        : { name: one.was.name ?? one.name, input: one.was.input, expected: one.was.expected }
    rows.push({
      key: `a${added++}`,
      kind: one.was === undefined ? 'add' : 'change',
      ...(one.addedFrom === undefined ? {} : { addedFrom: one.addedFrom }),
      index: null,
      original: null,
      proposed,
      kept,
      reason: one.reason,
      settled: one.settled === true,
    })
  }
  return rows
}

/** where every row stands as a review opens: what was settled before stays settled */
export const openingChoices = (rows: readonly ReviewRow[], accept = false): ReviewChoices => ({
  decisions: Object.fromEntries(
    rows
      .filter((row) => row.kind !== 'keep')
      .map((row) => [
        row.key,
        accept || row.settled ? ('accepted' as const) : ('pending' as const),
      ]),
  ),
  edits: {},
})

/**
 * How a row stands: the author's choice of what the proposal says of it,
 * or `custom` where their own version stands. Null for a row the proposal
 * leaves alone and the author did not touch.
 */
export const choiceOf = (row: ReviewRow, choices: ReviewChoices): Decision | null => {
  const own = row.key in choices.edits
  if (row.kind === 'keep') return own ? 'custom' : null
  if (decidedEarlier(row)) return own ? 'custom' : 'accepted'
  const decision = choices.decisions[row.key] ?? 'pending'
  // a custom choice with nothing written for it has not been made
  return decision === 'custom' && !own ? 'pending' : decision
}

/** whether a row still waits for the author */
export const waits = (row: ReviewRow, choices: ReviewChoices): boolean =>
  choiceOf(row, choices) === 'pending'

/**
 * What a row comes to. While it waits, a change or an addition is tried as
 * proposed, so the author sees what they are deciding about, and a removal
 * is tried as the example still there. `applying` asks what goes into the
 * editor instead: nothing the author has not accepted.
 */
const exampleOf = (
  row: ReviewRow,
  choices: ReviewChoices,
  applying: boolean,
): FormulaEditorTest | null => {
  const choice = choiceOf(row, choices)
  if (choice === 'custom') return choices.edits[row.key] ?? null
  const taken = choice === 'accepted' || (choice === 'pending' && !applying)
  switch (row.kind) {
    case 'keep':
      return row.original
    case 'remove':
      return choice === 'accepted' ? null : row.kept
    case 'add':
      return taken ? row.proposed : null
    case 'change':
      return taken ? row.proposed : row.kept
  }
}

/** the example a row shows and is tried as, or null where it is not part of the set */
export const shownOf = (row: ReviewRow, choices: ReviewChoices): FormulaEditorTest | null =>
  exampleOf(row, choices, false)

/** the examples the editor would hold if the proposal went in now */
export const appliedTests = (
  rows: readonly ReviewRow[],
  choices: ReviewChoices,
): readonly FormulaEditorTest[] =>
  rows.flatMap((row) => {
    const test = exampleOf(row, choices, true)
    return test === null ? [] : [test]
  })

/** the examples as a neighbour is told of them: what is settled, and what still waits */
export const reviewedExamples = (
  rows: readonly ReviewRow[],
  choices: ReviewChoices,
): readonly FormulaEditorReviewedExample[] =>
  rows.flatMap((row) => {
    const test = shownOf(row, choices)
    if (test === null) return []
    const choice = choiceOf(row, choices)
    return [
      {
        ...test,
        index: row.index,
        ...(choice === 'pending' && row.addedFrom !== undefined
          ? { addedFrom: row.addedFrom }
          : {}),
        // a removal that waits leaves the example the author's, as it was
        settled: row.kind === 'remove' || choice !== 'pending',
        ...(row.kind === 'change' && choice === 'rejected' ? { declined: true } : {}),
      },
    ]
  })

/** how many rows still wait for the author */
export const pendingOf = (rows: readonly ReviewRow[], choices: ReviewChoices): number =>
  rows.filter((row) => waits(row, choices)).length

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
    .filter((parameter) => !sameJson(before[parameter], after[parameter]))
    .map((parameter) => ({ parameter, before: before[parameter], after: after[parameter] }))

/**
 * Whether a change only rewrites text the proposed parameters no longer
 * take: every value it moves is text that stopped fitting, the example fits
 * once moved, and what it should come to stays. Such a change says nothing
 * new about the rule, and a line says so, so that the ones that do - another
 * option standing in, another amount - are the ones read closely.
 */
export const isFormatMove = (row: ReviewRow, schema: NormalizedInputSchema | null): boolean => {
  if (schema === null || row.kind !== 'change' || row.kept === null || row.proposed === null)
    return false
  if (row.proposed.expected !== row.kept.expected) return false
  const moved = inputChanges(row.kept.input, row.proposed.input)
  if (moved.length === 0 || validateValue(schema, row.proposed.input).length > 0) return false
  // the parameters whose value the example held no longer fits
  const unfit = new Set(
    validateValue(schema, row.kept.input).map((issue) => issue.path.split('/')[1]),
  )
  return moved.every((one) => {
    const parameter = schema.properties[one.parameter]
    return (
      parameter !== undefined &&
      kindOf(parameter) === 'text' &&
      typeof one.before === 'string' &&
      typeof one.after === 'string' &&
      unfit.has(one.parameter)
    )
  })
}
