import type { FormulaEditorProposal } from '@qualy/plugin-assessment-formula/surfaces'
import type { formulaCandidateDetail } from '../api.ts'
import * as m from '#messages'

// What the formula assistant reads off a run, apart from how it is drawn:
// which of its rounds can be put up for review in the formula's editor, as
// what, and how the run ended in words.

export const PANEL_ID = 'assessment-assist/formula-assistant'

export type Detail = typeof formulaCandidateDetail.Type
export type Run = Detail['run']
export type Round = Detail['rounds'][number]
export type Question = Round['pending'][number]

/** the reference a round is known by in the formula's editor, and in the draft's history once saved */
export const refOf = (roundId: string) => `assist-round:${roundId}`

export const running = (run: Run | undefined) =>
  run !== undefined && (run.status === 'queued' || run.status === 'running')

/**
 * A round as a proposal the formula's editor reviews, or null where there
 * is nothing to review: it was kept before a run said what the editor held,
 * or could not be tried at all. A round that does not compile is still put
 * up, with no word on the examples: its author reads why there.
 */
export const proposalOf = (detail: Detail, round: Round): FormulaEditorProposal | null => {
  const base = detail.request.editorBase
  if (base === null) return null
  const examples = round.stage === 'refused' ? [] : round.examples
  if (examples === null) return null
  return {
    ref: refOf(round.id),
    title: m.formula_proposalTitle(),
    source: round.source,
    base: { source: base.source, tests: base.tests },
    examples,
  }
}

/** how a run ended, as its steps say it */
export type Ending =
  | 'ready'
  | 'for-author'
  | 'budget'
  | 'no-progress'
  | 'infrastructure'
  | 'unchanged'
  | 'failed'

export const endingOf = (detail: Detail): Ending | null => {
  const { run } = detail
  if (running(run)) return null
  const round = detail.rounds.at(-1)
  const code = run.steps.findLast((step) => step.code.startsWith('end-'))?.code.slice(4)
  if (round === undefined || code === undefined) return 'failed'
  // a check that found nothing to change says so, rather than that it made a proposal
  if (
    code === 'ready' &&
    run.intent === 'check' &&
    round.source.trim() === detail.request.editorBase?.source.trim() &&
    (round.examples ?? []).length === 0
  ) {
    return 'unchanged'
  }
  return code === 'ready' ||
    code === 'for-author' ||
    code === 'budget' ||
    code === 'no-progress' ||
    code === 'infrastructure'
    ? code
    : 'failed'
}

export const endingWords = (ending: Ending, errorCode: string | null): string => {
  switch (ending) {
    case 'ready':
      return m.formula_endReady()
    case 'for-author':
      return m.formula_endForAuthor()
    case 'budget':
      return m.formula_endBudget()
    case 'no-progress':
      return m.formula_endNoProgress()
    case 'infrastructure':
      return m.formula_endInfrastructure()
    case 'unchanged':
      return m.formula_endUnchanged()
    case 'failed':
      return failureWords(errorCode)
  }
}

/** why a run stopped with nothing to read, in words its reader can act on */
export const failureWords = (code: string | null): string => {
  switch (code) {
    case 'tenant-disabled':
    case 'superseded':
    case 'needs-confirmation':
    case 'discarded':
      return m.failure_switch()
    case 'busy':
    case 'rate-limited':
      return m.failure_busy()
    case 'call-budget':
    case 'run-budget':
    case 'tenant-budget':
      return m.failure_budget()
    case 'output-invalid':
      return m.formula_noAnswer()
    case 'access-lost':
      return m.formula_errorGone()
    default:
      return m.failure_other()
  }
}

/** what a run was asked, in one line, for a list */
export const askedLine = (run: Run): string =>
  run.instruction ??
  (run.intent === 'check'
    ? m.formula_askedCheck()
    : run.intent === 'create'
      ? m.formula_askedCreate()
      : m.formula_askedOnward())

/** what the author said of one question: nothing yet, that it may stand, or what to do instead */
export type Answer =
  | { readonly kind: 'keep' }
  | { readonly kind: 'option'; readonly text: string }
  | { readonly kind: 'other'; readonly text: string }

export type Answers = Readonly<Record<string, Answer>>

/** the answers that say something to do: what goes back to the model */
export const repliesOf = (questions: readonly Question[], answers: Answers) =>
  questions.flatMap((one) => {
    const answer = answers[one.about]
    const text = answer === undefined || answer.kind === 'keep' ? '' : answer.text.trim()
    return text === '' ? [] : [{ about: one.about, answer: text }]
  })

/** how many questions the author has said nothing about */
export const unansweredOf = (questions: readonly Question[], answers: Answers) =>
  questions.filter((one) => {
    const answer = answers[one.about]
    return answer === undefined || (answer.kind === 'other' && answer.text.trim() === '')
  }).length
