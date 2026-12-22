/**
 * Where another plugin works on a formula beside its editor.
 *
 * The editor is this plugin's, and what else can be done with a formula is
 * not this plugin's to enumerate. A neighbour contributes a panel - a name
 * in the collection, and its content in the slot - that sits beside the
 * try-run. The panel reads what the editor holds, saved or not, and may put
 * a proposal up for review. Reviewing is the workbench's own: it shows the
 * proposed source against the author's, tries it on the examples as the
 * author settles them, says what moved in the parameters, and puts into the
 * editor what the author took, as an edit they save or undo like any other
 * - onto what the proposal was made from only, never over what the author
 * wrote since. The panel reads the review back; it applies nothing and
 * saves nothing.
 *
 * Browser-safe on purpose: carries nothing but the tokens and the shape of
 * what passes through them.
 */

import { Schema } from 'effect'
import { defineUiCollection, defineUiSlot } from '@qualy/ui-contract'
import { TextSchema } from '@qualy/text'
import type { Text } from '@qualy/text'

/** one panel a neighbour offers beside the try-run */
export interface FormulaEditorPanel {
  /** the panel's own id: its content draws only for it */
  readonly id: string
  /** what to call it in the editor's bar and tabs; the owning plugin translates it */
  readonly label: Text
  /** the mark it wears in the bar, from the few the editor draws */
  readonly icon?: 'sparkles'
  readonly order?: number
}

export const formulaEditorPanels = defineUiCollection<FormulaEditorPanel>({
  key: 'assessment-formula/editor-panels',
  schema: Schema.Struct({
    id: Schema.String.check(Schema.isMinLength(1)),
    label: TextSchema,
    icon: Schema.optional(Schema.Literal('sparkles')),
    order: Schema.optional(Schema.Number),
  }),
})

declare module '@qualy/ui-contract' {
  interface UiSlotContextTypes {
    'assessment-formula/editor-panel': FormulaEditorPanelContext
  }
}

/** a test case as the editor holds it: an expectation of '' only shows what comes out */
export interface FormulaEditorTest {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
  readonly expected: string
}

/**
 * What a proposal would have become of one example. `change`: one of the
 * editor's, with the input or the expectation it would take instead.
 * `remove`: one of the editor's it would drop. `add`: one of its own.
 * `settled` says the author already agreed to this, earlier in the same
 * exchange; anything else waits for them. `was` is what the author settled
 * the example on earlier in the exchange, where that is not what the editor
 * holds: rejecting the change keeps it, and a change back to what the
 * editor holds is a change of their word all the same.
 */
export type FormulaEditorExampleProposal =
  | {
      readonly kind: 'change'
      /** which of the base's examples */
      readonly index: number
      /** the whole input it would have; absent when the input stays */
      readonly input?: Readonly<Record<string, unknown>>
      /** the expectation it would have; absent when it stays */
      readonly expected?: string
      readonly reason: string | null
      readonly settled?: boolean
      readonly was?: FormulaEditorSettled
    }
  | {
      readonly kind: 'remove'
      readonly index: number
      readonly reason: string | null
      readonly settled?: boolean
      readonly was?: FormulaEditorSettled
    }
  | {
      readonly kind: 'add'
      readonly name: string
      readonly input: Readonly<Record<string, unknown>>
      readonly expected: string
      readonly reason: string | null
      readonly settled?: boolean
      readonly was?: FormulaEditorSettled
      /** Identifies a prior addition while a change to it still waits. */
      readonly addedFrom?: number
    }

/** an example as its author settled it earlier in an exchange */
export interface FormulaEditorSettled {
  readonly name?: string
  readonly input: Readonly<Record<string, unknown>>
  readonly expected: string
}

/** a change to a formula a neighbour puts up for its author to review */
export interface FormulaEditorProposal {
  readonly onDecision?: (status: 'applied' | 'declined' | 'stale') => void
  readonly saveFrom?: { ref: string; revision: number }
  readonly comparePublished?: boolean
  /** the neighbour's own reference for it, kept with the save that applies it */
  readonly ref: string
  /** what the workbench calls it while it is under review; the neighbour's words */
  readonly title: string
  /** the mark it wears while under review, from the few the workbench draws */
  readonly mark?: 'sparkles' | undefined
  readonly source: string
  /** what the editor held when it was made: it goes in onto that, and onto nothing else */
  readonly base: { readonly source: string; readonly tests: readonly FormulaEditorTest[] }
  readonly examples: readonly FormulaEditorExampleProposal[]
  /** what the author is told, and agrees to, before it goes in; the neighbour's words */
  readonly cautions?: readonly string[]
  /**
   * Set while the neighbour is making another of it: what it is doing, in
   * its words. The review then takes no decision and cannot be applied.
   */
  readonly busy?: string
  /** Why applying must wait, without locking decisions on the examples. */
  readonly applyHeld?: string
}

/** one example of a proposal under review, as the author has settled it so far */
export interface FormulaEditorReviewedExample extends FormulaEditorTest {
  /** which of the base's examples it is, or null for one the proposal adds */
  readonly index: number | null
  /** The proposal's reference to a previously settled addition, only while undecided. */
  readonly addedFrom?: number
  /**
   * The author's word: kept as it was, accepted from the proposal, or
   * written by them. False while what the proposal says of it still waits
   * for them.
   */
  readonly settled: boolean
  /** the proposal would have changed it, and the author kept it as it was */
  readonly declined?: boolean
}

/**
 * A place of the workbench's a panel may draw into: in the browser, an
 * element. Named by the one thing every element has, because this module
 * is also read where there is no browser and none of its types.
 */
export interface FormulaEditorPlace {
  readonly nodeType: number
}

export interface FormulaEditorPanelContext {
  /** the panel showing: a contributor draws only its own */
  readonly panel: string
  readonly functionId: string
  /** the saved draft revision the editor's content was made on */
  readonly draftRevision: number
  /** an archived formula takes no edit */
  readonly archived: boolean
  readonly narrow: boolean
  /**
   * What the editor holds now, saved or not. A case whose input is not
   * readable json is left out, and counted. A case its author has half
   * typed over is counted too: what is on screen for it makes no input yet,
   * and the input listed for it is the one it had before.
   */
  readonly current: {
    readonly source: string
    readonly tests: readonly FormulaEditorTest[]
    readonly unreadable: number
    readonly unfinished: number
  }
  /**
   * Puts a proposal up for review, in place of whichever was; null takes it
   * down. The same proposal put up again keeps what the author decided.
   */
  readonly review: (proposal: FormulaEditorProposal | null) => void
  /** the proposal under review, with its examples as the author has settled them so far */
  readonly reviewing: {
    readonly ref: string
    readonly examples: readonly FormulaEditorReviewedExample[]
    /**
     * The editor no longer holds what the proposal was made from, so it
     * cannot go in - and neither can anything made from it in turn.
     */
    readonly moved: boolean
  } | null
  /** the proposal last put into the editor and not saved or undone since */
  readonly applied: { readonly ref: string } | null
  /**
   * Says whether the panel has anything to offer on this formula. Until it
   * says it has, the editor shows no way into it.
   */
  readonly offer: (
    available: boolean,
    state?: {
      /** Can help start an empty draft. Never overrides an explicit tab choice. */
      readonly startOnBlank?: boolean
      /** Losing this document would interrupt work, even if another tab is visible. */
      readonly pending?: boolean
    },
  ) => void
  /** where the panel showing may put controls of its own, in the head of its column */
  readonly head: FormulaEditorPlace | null
}

/** the panel's content; every contributor renders for its own panel and nothing for the others */
export const formulaEditorPanelSlot = defineUiSlot({
  key: 'assessment-formula/editor-panel',
  cardinality: 'many',
})
