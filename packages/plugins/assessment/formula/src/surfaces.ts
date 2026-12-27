/**
 * Where another plugin proposes a change to a formula.
 *
 * The editor is this plugin's, and so is reading a change over: a contributor
 * hands over the formula as it would be, and is told how that ended. The page
 * shows it against what it was made from, tries it on its examples as the
 * author settles them, and saves what they took as the next revision of the
 * draft. The contributor draws nothing and saves nothing.
 *
 * Browser-safe on purpose: carries nothing but the token and the shape of
 * what passes through it.
 */

import { defineUiSlot } from '@qualy/ui-contract'
import type { NormalizedInputSchema } from '@qualy/value-schema'

declare module '@qualy/ui-contract' {
  interface UiSlotContextTypes {
    'assessment-formula/formula-review': FormulaReviewContext
  }
}

export interface ProposedExample {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
  readonly expected: string
}

/** a formula as its author has it; what it is written in stays what it is */
export interface ProposedFormula {
  readonly source: string
  readonly parameters: NormalizedInputSchema
  readonly examples: readonly ProposedExample[]
}

/**
 * How reading a proposal over ended: it was saved, or put down; or the draft
 * is not what it was made from any more, and another one is wanted.
 */
export type FormulaReviewEnd = 'applied' | 'declined' | 'stale'

export interface FormulaProposal {
  /** what the page calls it while it is read over; the contributor's words */
  readonly title: string
  /** the revision it was made from, which is the only one it goes in onto */
  readonly baseRevision: number
  readonly base: ProposedFormula
  /** examples go by their names: one of the same name is the same example */
  readonly formula: ProposedFormula
  /** somebody asked to see it, and the page turns to it; otherwise it only says that it waits */
  readonly asked: boolean
  readonly onEnd: (how: FormulaReviewEnd) => void
}

export interface FormulaReviewContext {
  readonly functionId: string
  /**
   * Puts a proposal up, in place of whichever was there. What it answers with
   * takes it down again, and with it what was decided about it.
   */
  readonly propose: (proposal: FormulaProposal) => () => void
}

export const formulaReviewSlot = defineUiSlot({
  key: 'assessment-formula/formula-review',
  cardinality: 'many',
})
