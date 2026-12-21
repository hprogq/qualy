import type {
  FormulaEditorProposal,
  FormulaEditorTest,
} from '@qualy/plugin-assessment-formula/surfaces'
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

/** the examples a proposal would leave the editor with, were every change in it taken */
export const proposedTests = (proposal: FormulaEditorProposal): readonly FormulaEditorTest[] => {
  const tests: (FormulaEditorTest | null)[] = proposal.base.tests.map((one) => one)
  const added: FormulaEditorTest[] = []
  for (const one of proposal.examples) {
    if (one.kind === 'add') added.push({ name: one.name, input: one.input, expected: one.expected })
    else if (one.kind === 'remove') tests[one.index] = null
    else {
      const was = tests[one.index]
      if (was !== null && was !== undefined)
        tests[one.index] = {
          name: one.was?.name ?? was.name,
          input: one.input ?? was.input,
          expected: one.expected ?? was.expected,
        }
    }
  }
  return [...tests.filter((one): one is FormulaEditorTest => one !== null), ...added]
}

/** a value with its keys in one order, so two spellings of one value compare equal */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value

const sameTests = (a: readonly FormulaEditorTest[], b: readonly FormulaEditorTest[]) =>
  JSON.stringify(canonical(a.map(({ name, input, expected }) => [name, input, expected]))) ===
  JSON.stringify(canonical(b.map(({ name, input, expected }) => [name, input, expected])))

/**
 * Whether the editor already holds all of what a proposal would make: its
 * source, and its examples with every change taken. Then there is nothing
 * to look at - which is not to say it was ever put there.
 */
export const holdsProposal = (
  proposal: FormulaEditorProposal,
  current: { readonly source: string; readonly tests: readonly FormulaEditorTest[] },
) => proposal.source === current.source && sameTests(proposedTests(proposal), current.tests)

/** how a run ended, as its steps say it */
export type Ending =
  | 'ready'
  | 'answered'
  | 'interrupted'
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
  // a candidate kept, and the next answer could not be had: the candidate stands
  if (
    round !== undefined &&
    (code === 'interrupted' || (code === undefined && run.status === 'succeeded'))
  )
    return 'interrupted'
  if (round === undefined || code === undefined) return 'failed'
  // a check that found nothing to change says so, rather than that it made a proposal
  const untouched =
    round.source.trim() === detail.request.editorBase?.source.trim() &&
    (round.examples ?? []).length === 0
  if (code === 'ready' && run.intent === 'check' && untouched) return 'unchanged'
  // a question answered in words, with nothing changed
  if (code === 'ready' && round.asked === 'question' && untouched) return 'answered'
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
    case 'answered':
      return m.formula_endAnswered()
    case 'interrupted':
      return m.formula_endInterrupted({ reason: failureWords(errorCode) })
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
    case 'archived':
      return m.formula_archived()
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

export interface Answer {
  readonly choice?: string
  readonly keep?: boolean
  readonly note?: string
}
export type Answers = Readonly<Record<string, Answer>>
export type OpenQuestion = Question & { readonly id: string }

/** Only the last candidate of each completed turn asked the author anything. */
export const questionsOf = (turns: readonly Detail[]): OpenQuestion[] => {
  const answered = new Set(turns.flatMap((turn) => turn.request.replies.map((one) => one.question)))
  return turns.flatMap((turn) => {
    const round = turn.rounds.at(-1)
    if (round === undefined || running(turn.run)) return []
    return round.pending
      .map((question, index) => ({
        ...question,
        id: round.id + ':' + index,
      }))
      .filter((question) => !answered.has(question.id))
  })
}

/** Keep the original index even when earlier questions have already been answered. */
export const repliesOf = (questions: readonly OpenQuestion[], answers: Answers) =>
  questions.flatMap(({ id }) => {
    const answer = answers[id]
    const note = answer?.note?.trim() ?? ''
    if (!answer?.keep && !answer?.choice && note === '') return []
    return [
      {
        question: id,
        ...(answer?.keep ? { keep: true } : answer?.choice ? { choice: answer.choice } : {}),
        ...(note ? { note } : {}),
      },
    ]
  })

/** what the author said of a question, in one line, for what they asked */
export const replyWords = (reply: Detail['request']['replies'][number]) =>
  [reply.kept ? m.formula_keepAsIs() : reply.choice, reply.note === '' ? null : reply.note]
    .filter((part): part is string => part !== null)
    .join('；')
