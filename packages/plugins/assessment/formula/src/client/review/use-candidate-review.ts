import { whileBusy } from '../while-busy.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { FormulaEditorProposal, FormulaEditorTest } from '../../surfaces.ts'
import {
  MOST_EXAMPLES,
  choiceOf,
  openingChoices,
  pendingOf,
  rowsOf,
  shownOf,
  type Decision,
  type ReviewChoices,
  type ReviewRow,
} from './candidate-review.ts'
import type { Contract } from './contract-diff.ts'

// One proposal under review in the workbench: the proposal, what the author
// has chosen about its examples, and what trying it on exactly those
// examples came to.
//
// There is one of these and everything draws from it - the source shown
// against the author's, the examples under it, the line that says where it
// stands, and what goes into the editor. A result is only ever shown for
// the examples it was asked about: change a choice and the marks of the
// last trial are gone until the next one answers.

/** one example's result, as the evaluator reports it */
export interface CaseResult {
  readonly passed?: boolean | undefined
  readonly expected?: string | undefined
  readonly actual?: string | undefined
  readonly problems?: unknown
  readonly refusal?: string | undefined
  readonly defect?: string | undefined
}

export type Trial =
  /** asked, not answered yet */
  | { readonly state: 'running'; readonly contract?: Contract }
  | {
      readonly state: 'done'
      readonly contract: Contract
      readonly results: Readonly<Record<string, CaseResult>>
    }
  /** the proposed source did not compile, or its parameters did not pass: the refusal as it arrived */
  | { readonly state: 'refused'; readonly cause: unknown }
  /** the compiler or the sandbox could not take it now */
  | { readonly state: 'unavailable' }

export interface CandidateReview {
  readonly proposal: FormulaEditorProposal
  readonly rows: readonly ReviewRow[]
  readonly choices: ReviewChoices
  /** how many examples still wait for a decision */
  readonly pending: number
  /** what trying the proposal on the examples as they stand came to */
  readonly trial: Trial
  /** the contract of what the proposal was made from; null when that does not compile, undefined while it is read */
  readonly base: Contract | null | undefined
  /** no choice is taken now: the proposal is being made again */
  readonly locked: boolean
  /**
   * The author's choice of what the proposal says of a row. `custom` puts
   * back what they wrote for it earlier, and is nothing where they wrote
   * nothing.
   */
  readonly decide: (key: string, decision: Exclude<Decision, 'pending'>) => void
  /**
   * Accepts or rejects everything the proposal says that still waits, at
   * one press. What the author decided already - a line by line choice,
   * what they wrote themselves, what they settled earlier in the exchange -
   * stays as it was decided.
   */
  readonly decideAll: (decision: 'accepted' | 'rejected') => void
  /** the author's own version of a row, in place of either side; null takes the example out */
  readonly edit: (key: string, test: FormulaEditorTest | null) => void
  /** lets go of what the author wrote for a row the proposal leaves alone */
  readonly revert: (key: string) => void
  /** asks for the trial again, after the compiler could not take it */
  readonly retry: () => void
}

type Evaluated = Contract & { readonly cases: readonly (CaseResult & { clientId: string })[] }

export interface ReviewEvaluator {
  /** tries a source on cases, each named by a key; rejects with the api's refusal */
  readonly evaluate: (
    source: string,
    cases: readonly { clientId: string; input: unknown; expected?: string }[],
  ) => Promise<Evaluated>
  /** compiles a source for its contract alone; rejects where it does not compile */
  readonly preview: (source: string) => Promise<Contract>
}

/** how many proposals' choices are kept while others are up */
const REMEMBERED = 20

/** the refusals that say nothing about the source: asked again, they may pass */
const UNAVAILABLE = new Set([
  'ASSESSMENT_FORMULA_AUTHORING_BUSY',
  'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE',
])

const tagOf = (error: unknown) => (error as { _tag?: unknown } | null | undefined)?._tag

/** every case tried, as many at a time as one evaluation runs */
const evaluateAll = async (
  evaluate: ReviewEvaluator['evaluate'],
  source: string,
  cases: readonly { clientId: string; input: unknown; expected?: string }[],
): Promise<Evaluated> => {
  let outcome = await evaluate(source, cases.slice(0, MOST_EXAMPLES))
  for (let from = MOST_EXAMPLES; from < cases.length; from += MOST_EXAMPLES) {
    const more = await evaluate(source, cases.slice(from, from + MOST_EXAMPLES))
    outcome = { ...outcome, cases: [...outcome.cases, ...more.cases] }
  }
  return outcome
}

export const useCandidateReview = (evaluator: ReviewEvaluator) => {
  const [held, setHeld] = useState<{
    readonly proposal: FormulaEditorProposal
    readonly rows: readonly ReviewRow[]
    readonly choices: ReviewChoices
  } | null>(null)
  // what the last trial answered, and which examples it was asked about
  const [answer, setAnswer] = useState<{
    readonly source: string
    readonly asked: string
    readonly trial: Trial
  } | null>(null)
  const [base, setBase] = useState<{
    readonly source: string
    readonly contract: Contract | null
  }>()
  const [attempt, setAttempt] = useState(0)
  // What was decided about the proposals put up before, by their reference:
  // one put up again - picked again from the panel that made it - is found
  // as it was left, for as long as the page stays open.
  const remembered = useRef(new Map<string, ReviewChoices>())

  const open = useCallback((proposal: FormulaEditorProposal | null) => {
    setHeld((now) => {
      if (proposal === null) return null
      // the same proposal put up again keeps what was decided about it
      if (now !== null && now.proposal.ref === proposal.ref) return { ...now, proposal }
      const rows = rowsOf(proposal)
      return {
        proposal,
        rows,
        choices: remembered.current.get(proposal.ref) ?? openingChoices(rows, !!proposal.saveFrom),
      }
    })
  }, [])
  const choicesNow = held?.choices
  const refNow = held?.proposal.ref
  useEffect(() => {
    if (refNow === undefined || choicesNow === undefined) return
    const kept = remembered.current
    kept.delete(refNow)
    kept.set(refNow, choicesNow)
    if (kept.size > REMEMBERED) kept.delete(kept.keys().next().value!)
  }, [refNow, choicesNow])

  // what is tried: every row that is part of the set as it stands
  const tried = useMemo(() => {
    if (held === null) return null
    const cases = held.rows.flatMap((row) => {
      const test = shownOf(row, held.choices)
      return test === null
        ? []
        : [
            {
              clientId: row.key,
              input: test.input,
              ...(test.expected === '' ? {} : { expected: test.expected }),
            },
          ]
    })
    return { cases, asked: JSON.stringify([held.proposal.source, cases]) }
  }, [held])

  const source = held?.proposal.source
  const asked = tried?.asked
  const { evaluate, preview } = evaluator
  useEffect(() => {
    if (source === undefined || tried === null || asked === undefined) return
    let live = true
    // a moment's pause, so a run of choices asks once
    const timer = setTimeout(() => {
      const ask: ReviewEvaluator['evaluate'] = (text, cases) =>
        whileBusy(
          () => evaluate(text, cases),
          () => live,
        )
      evaluateAll(ask, source, tried.cases).then(
        (outcome) => {
          if (!live) return
          setAnswer({
            source,
            asked,
            trial: {
              state: 'done',
              contract: { inputSchema: outcome.inputSchema, outputSchema: outcome.outputSchema },
              results: Object.fromEntries(outcome.cases.map((one) => [one.clientId, one])),
            },
          })
        },
        (cause: unknown) => {
          if (!live) return
          const tag = tagOf(cause)
          const refused =
            typeof tag === 'string' &&
            tag.startsWith('ASSESSMENT_FORMULA_') &&
            !UNAVAILABLE.has(tag)
          setAnswer({
            source,
            asked,
            trial: refused ? { state: 'refused', cause } : { state: 'unavailable' },
          })
        },
      )
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // `tried` moves exactly when `asked` does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, asked, attempt, evaluate])

  // the contract of what the proposal was made from, read once per source
  const baseSource = held?.proposal.base.source
  useEffect(() => {
    if (baseSource === undefined || base?.source === baseSource) return
    if (baseSource.trim() === '') {
      setBase({ source: baseSource, contract: null })
      return
    }
    let live = true
    whileBusy(
      () => preview(baseSource),
      () => live,
    ).then(
      (contract) => {
        if (live) setBase({ source: baseSource, contract })
      },
      () => {
        if (live) setBase({ source: baseSource, contract: null })
      },
    )
    return () => {
      live = false
    }
  }, [baseSource, base?.source, preview])

  const change = (next: (choices: ReviewChoices, rows: readonly ReviewRow[]) => ReviewChoices) =>
    setHeld((now) =>
      now === null || now.proposal.busy !== undefined
        ? now
        : { ...now, choices: next(now.choices, now.rows) },
    )
  const without = <T>(record: Readonly<Record<string, T>>, key: string) =>
    Object.fromEntries(Object.entries(record).filter(([one]) => one !== key))

  const review: CandidateReview | null =
    held === null || tried === null
      ? null
      : {
          proposal: held.proposal,
          rows: held.rows,
          choices: held.choices,
          pending: pendingOf(held.rows, held.choices),
          trial:
            answer !== null && answer.asked === tried.asked
              ? answer.trial
              : // Only the example results expire on a decision. Their labels
                // and the parameter comparison depend on the source alone.
                answer !== null && answer.source === source && answer.trial.state === 'done'
                ? { state: 'running', contract: answer.trial.contract }
                : { state: 'running' },
          base: base?.source === held.proposal.base.source ? base.contract : undefined,
          locked: held.proposal.busy !== undefined,
          decide: (key, decision) =>
            change((choices) =>
              decision === 'custom' && !(key in choices.edits)
                ? choices
                : { ...choices, decisions: { ...choices.decisions, [key]: decision } },
            ),
          decideAll: (decision) =>
            change((choices, rows) => ({
              ...choices,
              decisions: Object.fromEntries(
                Object.entries(choices.decisions).map(([key, now]) => {
                  const row = rows.find((one) => one.key === key)
                  return [
                    key,
                    row !== undefined && choiceOf(row, choices) === 'pending' ? decision : now,
                  ]
                }),
              ),
            })),
          edit: (key, test) =>
            change((choices, rows) => ({
              // a row the proposal says something about is the author's own from here
              decisions:
                rows.find((row) => row.key === key)?.kind === 'keep'
                  ? choices.decisions
                  : { ...choices.decisions, [key]: 'custom' },
              edits: { ...choices.edits, [key]: test },
            })),
          revert: (key) =>
            change((choices) => ({ ...choices, edits: without(choices.edits, key) })),
          retry: () => setAttempt((count) => count + 1),
        }

  return { review, open }
}
