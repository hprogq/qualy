import { useCallback, useMemo, useState } from 'react'
import type { FormulaProposal, ProposedExample } from '../../surfaces.ts'
import type { LanguageState } from '../language/use-language.ts'
import { useCompilation, type Compilation } from '../language/use-compilation.ts'
import { useOutcomes, type Case, type Tried } from '../language/use-outcomes.ts'
import {
  UNTOUCHED,
  rowsOf,
  shownOf,
  type Decision,
  type ReviewChoices,
  type ReviewRow,
} from './candidate-review.ts'

/**
 * One proposal being read over: the proposal, what its author has chosen
 * about its examples, and what the proposed formula makes of exactly those.
 * There is one of these and everything draws from it.
 */
export interface CandidateReview {
  readonly proposal: FormulaProposal
  readonly rows: readonly ReviewRow[]
  readonly choices: ReviewChoices
  readonly compilation: Compilation
  /** by a row's key */
  readonly tried: ReadonlyMap<string, Tried>
  /** `custom` puts back what they wrote earlier, and is nothing where they wrote nothing */
  readonly decide: (key: string, decision: Decision) => void
  /** the author's own version of a row, in place of either side; null takes the example out */
  readonly edit: (key: string, example: ProposedExample | null) => void
  /** lets go of what the author wrote for a row the proposal leaves alone */
  readonly revert: (key: string) => void
}

/** the proposal that is up, if one is, and the way for a contributor to put one there */
export const useProposal = () => {
  const [proposal, setProposal] = useState<FormulaProposal | null>(null)
  const propose = useCallback((next: FormulaProposal) => {
    setProposal(next)
    return () => setProposal((now) => (now === next ? null : now))
  }, [])
  return { proposal, propose, putDown: () => setProposal(null) }
}

/** keyed by the proposal: what was chosen about one says nothing of another */
export const useCandidateReview = (
  proposal: FormulaProposal,
  language: LanguageState,
): CandidateReview => {
  const [choices, setChoices] = useState<ReviewChoices>(UNTOUCHED)
  const { source, parameters } = proposal.formula
  const rows = useMemo(() => rowsOf(proposal), [proposal])
  const cases = useMemo(
    () =>
      rows.flatMap((row): Case[] => {
        const example = shownOf(row, choices)
        return example === null ? [] : [{ key: row.key, ...example }]
      }),
    [rows, choices],
  )
  const compilation = useCompilation(language, source, parameters)
  const tried = useOutcomes(compilation, parameters, cases)
  return {
    proposal,
    rows,
    choices,
    compilation,
    tried,
    decide: (key, decision) =>
      setChoices((now) =>
        decision === 'custom' && !(key in now.edits)
          ? now
          : { ...now, decisions: { ...now.decisions, [key]: decision } },
      ),
    edit: (key, example) =>
      setChoices((now) => ({
        decisions: { ...now.decisions, [key]: 'custom' },
        edits: { ...now.edits, [key]: example },
      })),
    revert: (key) =>
      setChoices((now) => ({
        ...now,
        edits: Object.fromEntries(Object.entries(now.edits).filter(([one]) => one !== key)),
      })),
  }
}
