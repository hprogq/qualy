import type { EditorProblem } from '../editor/draft/problem.ts'
import { problemWords } from '../editor/words.ts'
import { partOf, type SetupPart } from './parts.ts'
import * as m from '#messages'

// What still keeps a question from being saved, said once for each of its
// pages: the first kind of thing that is missing or wrong there, and how many
// of it there are. Which ones they are is said where they stand.

interface Owing {
  /** what is counted together */
  readonly kind: string
  readonly words: (count: number) => string
}

/** what one is about, so that nothing is counted twice */
const subjectOf = ({ entity, code }: EditorProblem): string =>
  entity === undefined ? code : JSON.stringify(entity)

const RANGE = new Set(['constant-out-of-range', 'constant-below-min', 'constant-above-max'])
const TABLE_WANTS = new Set([
  'table-blank',
  'table-condition-unnamed',
  'table-options-missing',
  'table-option-unnamed',
])

const said = (kind: string, words: (values: { count: number }) => string): Owing => ({
  kind,
  words: (count) => words({ count }),
})

const owingOf = (problem: EditorProblem, calculator: string): Owing => {
  const { block, code, entity } = problem
  const itself: Owing = { kind: code, words: () => problemWords(problem) }
  const plain = (words: () => string): Owing => ({ kind: code, words })
  switch (code) {
    case 'title-required':
      return plain(m.setup_owedTitle)
    case 'channels-required':
      return plain(m.setup_owedChannels)
    case 'group-required':
      return plain(m.setup_owedGroup)
    case 'fixed-value-required':
      return plain(m.setup_owedAmount)
    case 'calculator-unset':
      return plain(() => m.setup_owedChoice({ name: calculator }))
    case 'table-amount-missing':
      return { kind: code, words: () => m.setup_owedCells(countIn(problem)) }
    case 'constant-required':
      return said('values', m.setup_owedValues)
    case 'parameter-unset':
      return said('parameters', m.setup_owedParameters)
    case 'stages-required':
      return plain(m.setup_owedSteps)
    case 'escalation-required':
      return plain(m.setup_owedStepsAgain)
    case 'stage-unnamed':
    case 'stage-unset':
      return said('steps', m.setup_owedStepsUnset)
    case 'part-refused':
      return said('parts', m.setup_owedBasis)
    case 'stage-panel-last':
      return plain(m.setup_owedStepLast)
  }
  if (TABLE_WANTS.has(code)) return { kind: 'table', words: () => m.setup_owedTable() }
  if (RANGE.has(code)) return said('range', m.setup_owedRange)
  if (code.startsWith('constant-')) return said('wrong', m.setup_owedWrong)
  // what claims already stand on says itself what it would do to them
  if (block === 'recognitions' && entity !== undefined && !code.startsWith('recognition-strands')) {
    return said('recognitions', m.setup_owedJudged)
  }
  if (block === 'form' && entity !== undefined) return said('fields', m.setup_owedFields)
  return itself
}

const countIn = ({ values }: EditorProblem) => ({ count: Number(values?.['count'] ?? 1) })

/** what is owed on each page, in few words; a page that lacks nothing is left out */
export const owedBy = (
  problems: readonly EditorProblem[],
  /** what the way of scoring is called that nothing was chosen for yet */
  calculator: string,
): Partial<Record<SetupPart, string>> => {
  const pages = new Map<SetupPart, { readonly first: Owing; readonly subjects: Set<string> }>()
  for (const problem of problems) {
    const part = partOf(problem)
    const owing = owingOf(problem, calculator)
    const page = pages.get(part)
    if (page === undefined) {
      pages.set(part, { first: owing, subjects: new Set([subjectOf(problem)]) })
    } else if (page.first.kind === owing.kind) page.subjects.add(subjectOf(problem))
  }
  return Object.fromEntries(
    [...pages].map(([part, { first, subjects }]) => [part, first.words(subjects.size)]),
  )
}
