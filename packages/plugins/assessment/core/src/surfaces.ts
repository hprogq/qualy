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
  }),
})

declare module '@qualy/ui-contract' {
  interface UiSlotContextTypes {
    'assessment/calculator-editor': CalculatorEditorContext
    'assessment/calculator-summary': CalculatorSummaryContext
    'assessment/item-draft-source': ItemDraftSourceContext
    'assessment/item-origin': ItemOriginContext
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

/** one filing field carried by an external draft seed into the item editor */
export interface ExternalDraftField {
  readonly key: string
  readonly type: 'text' | 'date' | 'integer' | 'decimal' | 'choice' | 'boolean' | 'attachment'
  readonly label: string
  readonly required: boolean
  readonly options: readonly { readonly value: string; readonly label: string }[] | null
  readonly inMaterialRange: boolean | null
  readonly maxCount: number | null
}

export type ExternalPolicyQuestionKind =
  | 'entry-policy'
  | 'score-group'
  | 'entry-channel'
  | 'fixed-score'
  | 'unsupported'

/** a blocking unresolved policy question tied to a concrete editor control */
export interface ExternalPolicyQuestion {
  readonly id: string
  readonly topic: string
  readonly detail: string
  readonly kind: ExternalPolicyQuestionKind
  readonly expressible: boolean
}

/** explicit administrator decision bound to a concrete item configuration */
export type ExternalPolicyDecision =
  | {
      readonly questionId: string
      readonly kind: 'entry-policy'
      readonly choice: 'single-entry' | 'multi-max' | 'multi-sum' | 'multi-top-n'
    }
  | {
      readonly questionId: string
      readonly kind: 'score-group'
      readonly scoreGroupId: string
    }
  | {
      readonly questionId: string
      readonly kind: 'entry-channel'
      readonly channels: readonly ('participant' | 'administrative')[]
    }
  | {
      readonly questionId: string
      readonly kind: 'fixed-score'
      readonly value: string
    }

/** live subset of editor draft state relevant to external policy controls */
export interface ExternalDraftLiveState {
  readonly scoreGroupId: string
  readonly maxEntries: string
  readonly folding: 'sum' | 'max' | 'top-n'
  readonly topN: string
  readonly participant: boolean
  readonly administrative: boolean
  readonly fixedValue: string
}

export type ExternalDraftPatch = Partial<ExternalDraftLiveState>

/** non-destructive conflict reported after an external editing session has already started */
export interface ExternalSessionConflict {
  readonly message: string
  readonly existingItemId?: string | null
  readonly existingItemOpenable?: boolean
}

/** outcome returned by an external draft source's atomic save callback */
export type ExternalDraftSaveResult =
  | { readonly ok: true; readonly itemId: string; readonly item: unknown }
  | {
      readonly ok: false
      readonly kind: 'config-invalid'
      readonly issues: readonly { readonly path: string; readonly reason: string }[]
    }
  | {
      readonly ok: false
      readonly kind: 'conflict'
      readonly message: string
      readonly existingItemId?: string | null
      readonly existingItemOpenable?: boolean
    }
  | { readonly ok: false; readonly kind: 'error'; readonly message: string }

/** plain configuration seed handed to the item editor by an external draft source */
export interface ExternalDraftSeed {
  readonly sourceKey: string
  readonly title: string
  readonly description: string | null
  readonly scoreGroupId: string | null
  readonly channel: 'participant' | 'administrative'
  readonly maxEntries: number | null
  readonly aggregator: 'sum' | 'max'
  readonly fixedValue: string | null
  readonly fields: readonly ExternalDraftField[]
  readonly policyQuestions?: readonly ExternalPolicyQuestion[]
  readonly saveDraft: (payload: {
    readonly itemType: string
    readonly title: string
    readonly scoreGroupId: string
    readonly maxEntries: number | null
    readonly config: {
      readonly entryChannels: readonly ('participant' | 'administrative')[]
      readonly formConfig: unknown
      readonly scoringConfig: unknown
      readonly reviewPolicy: unknown
      readonly displayConfig?: unknown
    }
    readonly policyDecisions?: readonly ExternalPolicyDecision[]
  }) => Promise<ExternalDraftSaveResult>
}

/**
 * Where another plugin feeds an unsaved question draft into the item editor
 * (for example, an AI-drafted candidate opened for full review and saving)
 * and renders its context card above the editor tabs.
 */
export const itemDraftSourceSlot = defineUiSlot({
  key: 'assessment/item-draft-source',
  cardinality: 'many',
})

export interface ItemDraftSourceContext {
  readonly batchId: string
  readonly sourceKey: string
  /** `load` resolves the seed and owns its save callback; `banner` renders context and policy controls inside the editor */
  readonly phase: 'load' | 'banner'
  readonly onReady: (seed: ExternalDraftSeed) => void
  readonly onError: (error: {
    readonly message: string
    readonly existingItemId?: string | null
    readonly existingItemOpenable?: boolean
  }) => void
  /** called when a background refresh detects adoption or revision drift AFTER the editing session is live */
  readonly onSessionConflict?: (conflict: ExternalSessionConflict) => void
  readonly onClose: () => void
  /** banner-phase live editor context for config-bound policy decision controls */
  readonly groups?: readonly { readonly id: string; readonly name: string }[]
  readonly liveDraft?: ExternalDraftLiveState
  readonly policyDecisions?: readonly ExternalPolicyDecision[]
  readonly onApplyPolicyDecision?: (
    decision: ExternalPolicyDecision,
    patch: ExternalDraftPatch,
  ) => void
  readonly disabled?: boolean
}

/**
 * Provenance or origin strip rendered above the tabs of an existing saved
 * question, owned by whichever plugin created it.
 */
export const itemOriginSlot = defineUiSlot({
  key: 'assessment/item-origin',
  cardinality: 'many',
})

export interface ItemOriginContext {
  readonly batchId: string
  readonly itemId: string
}
