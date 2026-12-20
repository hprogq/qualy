/**
 * Where another plugin may offer something to do with a formula from its
 * editor.
 *
 * The editor is this plugin's, and what else can be done with a formula is
 * not this plugin's to enumerate: a neighbour that works on formulas puts
 * its entry here, and the editor never learns what it is. Browser-safe on
 * purpose: carries nothing but the token and what passes through it.
 */

import { defineUiSlot } from '@qualy/ui-contract'

declare module '@qualy/ui-contract' {
  interface UiSlotContextTypes {
    'assessment-formula/editor-actions': FormulaEditorActionsContext
  }
}

export interface FormulaEditorActionsContext {
  readonly functionId: string
  /** the draft revision last saved, which a neighbour reads the draft at */
  readonly draftRevision: number
  /** the editor holds changes not saved yet, which a neighbour would not see */
  readonly dirty: boolean
  /** an archived formula takes no new draft */
  readonly archived: boolean
  /** narrow layout, for an entry that sizes itself to the bar */
  readonly narrow: boolean
}

/** the bar's seat for a neighbour's entry; each contributor draws its own */
export const formulaEditorActionsSlot = defineUiSlot({
  key: 'assessment-formula/editor-actions',
  cardinality: 'many',
})
