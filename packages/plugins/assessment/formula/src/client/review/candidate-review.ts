import type {
  FormulaEditorProposal,
  FormulaEditorReviewedExample,
  FormulaEditorTest,
} from '../../surfaces.ts'

// A proposal's examples, as its author settles them.
//
// A proposal says what it would do with each example the editor holds -
// leave it, change it, drop it - and which it would add. Nothing of that is
// the author's until they say so: every row it touches waits for a
// decision, and the author may also write a row themselves or take one out.
// What is tried, what would go into the editor and what a neighbour is told
// all follow from that one set of choices, so the three cannot come apart.

/** the most examples a formula holds, and one evaluation runs */
export const MOST_EXAMPLES = 50

export type Decision = 'pending' | 'accepted' | 'rejected'

export interface ReviewRow {
  readonly key: string
  /** `keep`: the proposal leaves it as it is */
  readonly kind: 'keep' | 'change' | 'remove' | 'add'
  /** which of the base's examples it is; null for one the proposal adds */
  readonly index: number | null
  readonly original: FormulaEditorTest | null
  /** the example as the proposal would have it; null where it would drop it */
  readonly proposed: FormulaEditorTest | null
  readonly reason: string | null
  /** the author agreed to it before this review began */
  readonly settled: boolean
}

export interface ReviewChoices {
  readonly decisions: Readonly<Record<string, Decision>>
  /** what the author wrote for a row themselves, in place of either side */
  readonly edits: Readonly<Record<string, FormulaEditorTest>>
  /** the rows the author took out themselves */
  readonly dropped: readonly string[]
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
    if (one === undefined) return { ...base, kind: 'keep', proposed: original, reason: null }
    if (one.kind === 'remove') {
      return { ...base, kind: 'remove', proposed: null, reason: one.reason }
    }
    const proposed = {
      name: original.name,
      input: one.input ?? original.input,
      expected: one.expected ?? original.expected,
    }
    // a change that changes nothing is no change
    return sameJson(proposed, original)
      ? { ...base, kind: 'keep', proposed: original, reason: null, settled: false }
      : { ...base, kind: 'change', proposed, reason: one.reason }
  })
  let added = 0
  for (const one of proposal.examples) {
    if (one.kind !== 'add') continue
    rows.push({
      key: `a${added++}`,
      kind: 'add',
      index: null,
      original: null,
      proposed: { name: one.name, input: one.input, expected: one.expected },
      reason: one.reason,
      settled: one.settled === true,
    })
  }
  return rows
}

/** where every row stands as a review opens: what was settled before stays settled */
export const openingChoices = (rows: readonly ReviewRow[]): ReviewChoices => ({
  decisions: Object.fromEntries(
    rows
      .filter((row) => row.kind !== 'keep')
      .map((row) => [row.key, row.settled ? ('accepted' as const) : ('pending' as const)]),
  ),
  edits: {},
  dropped: [],
})

/** a row's decision; null for a row the proposal leaves alone */
export const decisionOf = (row: ReviewRow, choices: ReviewChoices): Decision | null =>
  row.kind === 'keep' ? null : (choices.decisions[row.key] ?? 'pending')

/** whether a row still waits for the author */
export const waits = (row: ReviewRow, choices: ReviewChoices): boolean =>
  !choices.dropped.includes(row.key) &&
  choices.edits[row.key] === undefined &&
  decisionOf(row, choices) === 'pending'

/** which side of a row counts, once its choices are read */
type Side = 'original' | 'proposed' | 'edited' | 'absent'

/**
 * What a row comes to. While it waits, a change or an addition is tried as
 * proposed, so the author sees what they are deciding about, and a removal
 * is tried as the example still there. `applying` asks what goes into the
 * editor instead: nothing the author has not taken.
 */
const sideOf = (row: ReviewRow, choices: ReviewChoices, applying: boolean): Side => {
  if (choices.dropped.includes(row.key)) return 'absent'
  if (choices.edits[row.key] !== undefined) return 'edited'
  const decision = decisionOf(row, choices)
  const untaken = decision === 'rejected' || (applying && decision === 'pending')
  switch (row.kind) {
    case 'keep':
      return 'original'
    case 'remove':
      return decision === 'accepted' ? 'absent' : 'original'
    case 'add':
      return untaken ? 'absent' : 'proposed'
    case 'change':
      return untaken ? 'original' : 'proposed'
  }
}

const testOf = (row: ReviewRow, choices: ReviewChoices, side: Side): FormulaEditorTest | null =>
  side === 'absent'
    ? null
    : side === 'edited'
      ? choices.edits[row.key]!
      : side === 'original'
        ? row.original
        : row.proposed

/** the example a row shows and is tried as, or null where it is not part of the set */
export const shownOf = (row: ReviewRow, choices: ReviewChoices): FormulaEditorTest | null =>
  testOf(row, choices, sideOf(row, choices, false))

/** the examples the editor would hold if the proposal went in now */
export const appliedTests = (
  rows: readonly ReviewRow[],
  choices: ReviewChoices,
): readonly FormulaEditorTest[] =>
  rows.flatMap((row) => {
    const test = testOf(row, choices, sideOf(row, choices, true))
    return test === null ? [] : [test]
  })

/** the examples as a neighbour is told of them: what is settled, and what still waits */
export const reviewedExamples = (
  rows: readonly ReviewRow[],
  choices: ReviewChoices,
): readonly FormulaEditorReviewedExample[] =>
  rows.flatMap((row) => {
    const side = sideOf(row, choices, false)
    const test = testOf(row, choices, side)
    if (test === null) return []
    return [
      {
        ...test,
        index: row.index,
        // a removal that waits leaves the example the author's, as it was
        settled: row.kind === 'remove' || !waits(row, choices),
        ...(row.kind === 'change' && side === 'original' ? { declined: true } : {}),
      },
    ]
  })

/** how many rows still wait for the author */
export const pendingOf = (rows: readonly ReviewRow[], choices: ReviewChoices): number =>
  rows.filter((row) => waits(row, choices)).length

/** one parameter of an example that the proposal would give another value */
export interface InputChange {
  readonly parameter: string
  /** undefined: the example did not have it */
  readonly before: unknown
  /** undefined: the proposal takes it away */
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
