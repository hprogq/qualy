/**
 * Where another plugin works on a formula beside its editor.
 *
 * The editor is this plugin's, and what else can be done with a formula is
 * not this plugin's to enumerate. A neighbour contributes a panel - a name
 * in the collection, and its content in the slot - that sits beside the
 * try-run. The panel reads what the editor holds, saved or not; it may show
 * a source it proposes against the buffer, and put a proposal into the
 * editor as an edit, which the author saves or undoes like any other. The
 * editor never learns what the neighbour is, and the neighbour never saves
 * anything itself.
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
  readonly order?: number
}

export const formulaEditorPanels = defineUiCollection<FormulaEditorPanel>({
  key: 'assessment-formula/editor-panels',
  schema: Schema.Struct({
    id: Schema.String.check(Schema.isMinLength(1)),
    label: TextSchema,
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

/** a change a neighbour puts into the editor, and what it was made from */
export interface FormulaEditorChange {
  /** the neighbour's own reference for it, kept with the save that applies it */
  readonly ref: string
  readonly source: string
  readonly tests: readonly FormulaEditorTest[]
  /** what the editor held when the change was made: it goes in only onto that */
  readonly base: { readonly source: string; readonly tests: readonly FormulaEditorTest[] }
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
   * readable json is left out, and counted.
   */
  readonly current: {
    readonly source: string
    readonly tests: readonly FormulaEditorTest[]
    readonly unreadable: number
  }
  /** shows a source against the editor's buffer in place of the editor; null closes it */
  readonly preview: (source: string | null) => void
  /** the source being shown against the buffer, if any */
  readonly previewing: string | null
  /** puts a change into the editor, unless the editor no longer holds what it was made from */
  readonly apply: (change: FormulaEditorChange) => 'applied' | 'moved'
  /** the change last put into the editor and not saved or undone since */
  readonly applied: { readonly ref: string } | null
  /** takes the change last put in back out: its source and its cases together */
  readonly undo: () => void
}

/** the panel's content; every contributor renders for its own panel and nothing for the others */
export const formulaEditorPanelSlot = defineUiSlot({
  key: 'assessment-formula/editor-panel',
  cardinality: 'many',
})
