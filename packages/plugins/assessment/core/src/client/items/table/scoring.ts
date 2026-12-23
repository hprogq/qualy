import { type NormalizedInputSchema } from '@qualy/value-schema'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'

import {
  LOOKUP_REF,
  TABLE_WORDS_MOST,
  optionsMost,
  tableInputSchema,
  tableIssues,
  tableOf,
  type ScoreTable,
  type TableIssue,
} from '../../../scoring/score-table.ts'
import type { Contract, EditorProblem, ScoringDraft } from '../editor/model.ts'
import { isBlank, tidy, writtenColumns, writtenRows } from './edits.ts'
import { TITLE_CELLS, cellAt, nameCell } from './places.ts'

// A question scored by a table, as the rest of its form sees it: what the
// table asks, and what is still wanted of it.
//
// A formula's parameters have to be asked of the server, which alone can
// read a formula. A table is read right here, so its conditions are rows of
// the form from the moment they are named, and nothing waits for an answer.

/** the table a question is scored by, or null where it is scored by something else, or cannot be read */
export const tableIn = (scoring: ScoringDraft): ScoreTable | null =>
  scoring.method === 'calculated' && scoring.calculator.ref === LOOKUP_REF
    ? tableOf(scoring.calculator.config)
    : null

/**
 * What the table asks of a record, in the shape every arithmetic says it in.
 *
 * An option nobody has named yet is not on offer, and a condition nobody has
 * named goes by `unnamed` until it is.
 */
export const tableContract = (table: ScoreTable, unnamed: string): Contract => ({
  inputSchema: tableInputSchema({
    axes: table.axes.map((axis) => ({
      ...axis,
      title: axis.title.trim() === '' ? unnamed : axis.title,
      options: axis.options.filter((one) => one.label.trim() !== ''),
    })),
  }) as NormalizedInputSchema,
  outputSchema: SCORE_AMOUNT_SCHEMA,
  form: { valid: true, issues: [] },
  bindableFields: [],
})

type Tone = EditorProblem['tone']

/** the code each finding is said under; what is only missing waits, what is wrong stops */
const SAID = {
  'axis-unnamed': ['table-condition-unnamed', 'pending'],
  'options-missing': ['table-options-missing', 'pending'],
  'option-unnamed': ['table-option-unnamed', 'pending'],
  'amount-missing': ['table-amount-missing', 'pending'],
  'axis-repeated': ['table-condition-repeated', 'error'],
  'option-repeated': ['table-option-repeated', 'error'],
  'words-too-long': ['table-words-long', 'error'],
  'options-too-many': ['table-options-many', 'error'],
  'amount-invalid': ['table-amount-invalid', 'error'],
  // read off the page as no table at all, so never said of one
  shape: ['calculator-refused', 'error'],
} as const satisfies Record<TableIssue['code'], readonly [string, Tone]>

const BLANK = ['table-blank', 'pending'] as const

/** what the sentence about a kind of finding needs besides how many there are of it */
const wordsOf = (table: ScoreTable, issue: TableIssue): Readonly<Record<string, string | number>> =>
  issue.code === 'option-repeated'
    ? { name: table.axes[issue.axis]!.options[issue.option]!.label.trim() }
    : issue.code === 'options-too-many'
      ? { max: optionsMost(issue.axis) }
      : issue.code === 'words-too-long'
        ? { max: TABLE_WORDS_MOST }
        : {}

/**
 * What stands between a table and a save, one line to a kind of thing with
 * how many of it there are: forty cells without an amount are one thing to
 * do. A table nobody has begun says that alone.
 */
export const tableProblems = (table: ScoreTable): readonly EditorProblem[] => {
  if (isBlank(table)) return [{ block: 'table', code: BLANK[0], tone: BLANK[1] }]
  const found = new Map<string, { tone: Tone; count: number; first: TableIssue }>()
  for (const issue of tableIssues(table)) {
    const [code, tone] = SAID[issue.code]
    const said = found.get(code)
    // of several names given twice the first is said, which is where to look
    found.set(code, { tone, count: (said?.count ?? 0) + 1, first: said?.first ?? issue })
  }
  return (
    [...found]
      .map(([code, { tone, count, first }]) => ({
        block: 'table' as const,
        code,
        tone,
        values: { count, ...wordsOf(table, first) },
      }))
      // what is wrong is said before what is only missing
      .toSorted((a, b) => (a.tone === b.tone ? 0 : a.tone === 'error' ? -1 : 1))
  )
}

// ---- where on the paper --------------------------------------------------

/** one cell something is said of */
export interface Mark {
  readonly code: string
  readonly tone: Tone
}

/** the cells that still want something, by their places on the paper as it lies there */
export const marksOn = (paper: ScoreTable): ReadonlyMap<string, Mark> => {
  const table = tidy(paper)
  if (isBlank(table)) {
    return new Map([[TITLE_CELLS[0], { code: BLANK[0], tone: BLANK[1] }]])
  }
  const rows = writtenRows(paper)
  const columns = writtenColumns(paper)
  // with none written in, the first of the blank ones is where to begin
  const nameOf = (axis: number, option: number) =>
    nameCell(axis, (axis === 0 ? rows : columns)[option] ?? 0)
  const placeOf = (issue: TableIssue): string | null => {
    switch (issue.code) {
      case 'shape':
        return null
      case 'amount-missing':
      case 'amount-invalid':
        return cellAt(rows[issue.row]!, columns[issue.column]!)
      case 'axis-unnamed':
      case 'axis-repeated':
        return TITLE_CELLS[issue.axis]!
      case 'words-too-long':
        return issue.option === undefined
          ? TITLE_CELLS[issue.axis]!
          : nameOf(issue.axis, issue.option)
      case 'options-missing':
        return nameOf(issue.axis, 0)
      case 'options-too-many':
        return nameOf(issue.axis, optionsMost(issue.axis))
      case 'option-unnamed':
      case 'option-repeated':
        return nameOf(issue.axis, issue.option)
    }
  }
  const marks = new Map<string, Mark>()
  for (const issue of tableIssues(table)) {
    const [code, tone] = SAID[issue.code]
    const place = placeOf(issue)
    if (place !== null && !marks.has(place)) marks.set(place, { code, tone })
  }
  return marks
}
