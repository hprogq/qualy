import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormulaProposal } from '../../surfaces.ts'
import { canonicalJson, textMark } from '../draft/content.ts'
import type { LanguageState } from '../language/use-language.ts'
import { useCompilation, type Compilation } from '../language/use-compilation.ts'
import { useOutcomes, type Case, type Tried } from '../language/use-outcomes.ts'
import {
  UNTOUCHED,
  rowsOf,
  shownOf,
  type ReviewChoices,
  type ReviewRow,
} from './candidate-review.ts'

/** a proposal that waits, and what its author has decided about it so far */
export interface Waiting {
  readonly proposal: FormulaProposal
  readonly rows: readonly ReviewRow[]
  readonly choices: ReviewChoices
  readonly onChoices: (change: (now: ReviewChoices) => ReviewChoices) => void
}

const markOf = ({ baseRevision, base, formula }: FormulaProposal): string =>
  textMark(canonicalJson([baseRevision, base, formula]))

/**
 * The proposal that waits, if one does, and the way for a contributor to put
 * one there. What was decided about it is held with it and not where it is
 * read: a look at the draft in between costs nothing, nor does putting the very
 * same one up again. Of another one it says nothing.
 */
export const useProposal = () => {
  const [held, setHeld] = useState<{
    readonly proposal: FormulaProposal
    readonly choices: ReviewChoices
  } | null>(null)
  const last = useRef<{ readonly mark: string; readonly choices: ReviewChoices }>(undefined)
  useEffect(() => {
    if (held !== null) last.current = { mark: markOf(held.proposal), choices: held.choices }
  }, [held])
  const propose = useCallback((proposal: FormulaProposal) => {
    const again = last.current?.mark === markOf(proposal) ? last.current.choices : UNTOUCHED
    setHeld({ proposal, choices: again })
    return () => setHeld((now) => (now?.proposal === proposal ? null : now))
  }, [])
  const waiting = useMemo(
    (): Waiting | null =>
      held === null
        ? null
        : {
            ...held,
            rows: rowsOf(held.proposal),
            onChoices: (change) =>
              setHeld((now) => (now === null ? null : { ...now, choices: change(now.choices) })),
          },
    [held],
  )
  return { waiting, propose, putDown: () => setHeld(null) }
}

/** a proposal being read over: what the proposed formula makes of the examples as they were settled */
export interface CandidateReview extends Waiting {
  readonly compilation: Compilation
  /** by a row's key */
  readonly tried: ReadonlyMap<string, Tried>
}

export const useCandidateReview = (waiting: Waiting, language: LanguageState): CandidateReview => {
  const { proposal, rows, choices } = waiting
  const { source, parameters } = proposal.formula
  const cases = useMemo(
    () =>
      rows.flatMap((row): Case[] => {
        const example = shownOf(row, choices)
        return example === null ? [] : [{ key: row.key, ...example }]
      }),
    [rows, choices],
  )
  const compilation = useCompilation(language, source, parameters)
  return { ...waiting, compilation, tried: useOutcomes(compilation, parameters, cases) }
}
