/**
 * Where another plugin plugs its arithmetic into a question's editor.
 *
 * A question's scoring is authored in this plugin's editor, but WHAT can do
 * the arithmetic is not this plugin's to enumerate: a calculator arrives as
 * a scoring driver, and its configuration is a language only its own plugin
 * speaks. So the editor offers two seats. The collection says which
 * calculators an administrator may choose between; the slot is where the
 * chosen one edits its own configuration. Assessment core never learns what
 * a formula is, and no calculator plugin has to know how a question is
 * edited around it.
 *
 * Browser-safe on purpose: this module is imported by client code on both
 * sides, and carries nothing but tokens and the shape of what passes
 * through them.
 */

import { Schema } from 'effect'
import { defineUiCollection, defineUiSlot } from '@qualy/ui-contract'
import { TextSchema } from '@qualy/text'
import type { Text } from '@qualy/text'

/** one calculator an administrator may choose for a question */
export interface CalculatorAuthoringOption {
  /** the scoring driver's own reference, as the plan will freeze it */
  readonly ref: string
  /** what to call it in the chooser; the owning plugin translates it */
  readonly label: Text
  readonly order?: number
  /**
   * `itself` when choosing this calculator takes steps its own editor walks
   * through and finishes (see `CalculatorEditorContext.chooser`). The host
   * then draws no confirming button beside it: two ways to finish one choice
   * would leave the reader guessing which of them counts.
   */
  readonly confirms?: 'itself'
  /**
   * Where the choice is set up: on the `line` that chose it, for a setting
   * as small as one figure; on the `page` under that line, as wide as the
   * form, for one that is worked on together with the rest of the question.
   * Left out, it is set up in the chooser, which has a window to itself.
   */
  readonly editor?: 'line' | 'page'
}

/**
 * The calculators on offer. Every plugin that ships a scoring driver an
 * administrator may pick contributes one entry - including this one, for
 * its own built-in arithmetic: a chooser assembled from the manifest and a
 * chooser with one name hard-coded into it would drift apart the first time
 * a driver was added.
 */
export const calculatorAuthoringOptions = defineUiCollection<CalculatorAuthoringOption>({
  key: 'assessment/calculator-authoring-options',
  // decoded where it is contributed, so a malformed entry fails at the plugin
  // that wrote it, at boot - rather than reaching a chooser through the
  // manifest and failing in front of whoever opened the screen
  schema: Schema.Struct({
    ref: Schema.String.check(Schema.isMinLength(1)),
    label: TextSchema,
    order: Schema.optional(Schema.Number),
    confirms: Schema.optional(Schema.Literal('itself')),
    editor: Schema.optional(Schema.Literals(['line', 'page'])),
  }),
})

declare module '@qualy/ui-contract' {
  interface UiSlotContextTypes {
    'assessment/calculator-editor': CalculatorEditorContext
    'assessment/calculator-summary': CalculatorSummaryContext
  }
}

/**
 * Editing the chosen calculator's own configuration.
 *
 * Every contributor renders for its own reference and nothing for the
 * others, so the seat holds exactly one editor at a time however many
 * plugins sit in it.
 */
export const calculatorEditorSlot = defineUiSlot({
  key: 'assessment/calculator-editor',
  cardinality: 'many',
})

export interface CalculatorEditorContext {
  /** the round being configured: a calculator may only offer what this
   *  batch's administrators are allowed to bind */
  readonly batchId: string
  /** the question, or null while it is still being composed */
  readonly itemId: string | null
  /** what is chosen now - the reference decides whose editor renders */
  readonly calculator: { readonly ref: string; readonly config: unknown }
  /**
   * Whether this arithmetic runs once per filing or once for the question.
   *
   * A scoring fact, not a question-type one: a calculator has to know which
   * it is being asked for before it can word its own controls, and every
   * calculator faces the same two cases.
   */
  readonly amountPer: 'entry' | 'item'
  /**
   * What records already stand on: for each parameter, the values some claim
   * was determined as. An editor that could take one of them away holds it
   * where it is, rather than letting it go and having the save refused.
   */
  readonly standing?: Readonly<Record<string, readonly string[]>>
  readonly disabled: boolean
  /** a change to what the question will be scored by; the editor owns the
   *  shape of `config` and nothing else reads into it */
  readonly onChange: (calculator: { readonly ref: string; readonly config: unknown }) => void
  /**
   * Set when the editor is drawn inside the chooser rather than in the page.
   *
   * The frame and the way out are the host's; everything inside is the
   * editor's, which has the whole height to lay out in. An editor that
   * declared `confirms: 'itself'` finishes with `commit`: the choice made
   * and applied in one act, and the chooser shut behind it.
   */
  readonly chooser?: {
    readonly commit: (calculator: { readonly ref: string; readonly config: unknown }) => void
    readonly close: () => void
  }
}

/**
 * Saying what the chosen calculator is, in one line, where the question
 * editor shows its scoring method. The owner of the arithmetic renders it:
 * a formula's name and version are the formula plugin's to know, and the
 * editor only offers the seat and the reference.
 */
export const calculatorSummarySlot = defineUiSlot({
  key: 'assessment/calculator-summary',
  cardinality: 'many',
})

export interface CalculatorSummaryContext {
  readonly batchId: string
  readonly itemId: string | null
  readonly calculator: { readonly ref: string; readonly config: unknown }
}
