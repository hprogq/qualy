import { type AtomicSchema, inputOrder, type NormalizedInputSchema } from '@qualy/value-schema'
import type { FieldDraft as ValueDraft } from '@qualy/web-value-form/model'
import type { ScoringConfiguration } from '../../../../scoring/configuration.ts'

// One question as the editor holds it.
//
// The editor speaks three concepts and nothing else: how a record comes to
// be (the mode and the doors), what the arithmetic needs (parameters, each
// a fixed value or a determination), and what the form asks (fields, some
// of them the filing side of a determination). Everything the api stores -
// item types, review policies, recognitions, bindings, default field ids -
// is written from those three (writing.ts) and read back into them
// (reading.ts), so a person composing a question never meets a stored
// concept they did not choose.
//
// All of it is plain data and pure functions: nothing here renders, fetches
// or runs an effect, which is what lets the same reading be tested without a
// screen and reused by every panel of the editor.

/** how a question's records come to be */
export type Mode = 'review' | 'direct' | 'automatic'

export type FieldType =
  | 'text'
  | 'date'
  | 'integer'
  | 'decimal'
  | 'choice'
  | 'boolean'
  | 'attachment'

/** one option of a choice field; a person edits the label and nothing else */
export interface OptionDraft {
  id: string
  value: string
  label: string
  enabled: boolean
}

/**
 * One field as the editor holds it: every setting of every kind, flat, so
 * that changing a field's kind keeps what the kinds share and a consumer
 * never has to narrow a union to read a label.
 */
export interface FieldDraft {
  id: string
  key: string
  type: FieldType
  label: string
  description: string
  required: boolean
  minLength: string
  maxLength: string
  pattern: string
  min: string
  max: string
  /** date only: whether the answer must fall inside the round's material window */
  inMaterialRange: boolean
  maxScale: string
  options: OptionDraft[]
  maxCount: string
  maxSizeMb: string
  accept: string
}

/**
 * One determination the arithmetic will read.
 *
 * `id` is the server's identity once it has one and null while the fact is
 * still being composed - a new one is addressed by its handle until a save
 * mints it. `refinement` narrows what may be determined; null means exactly
 * what the parameter admits. `fieldId` names the form field whose filing is
 * the determination's starting point, when there is one, and `brought` says
 * that field came with the determination and has not been saved: it is the
 * determination's to take away again.
 */
export interface RecognitionDraft {
  id: string | null
  label: string
  description: string
  refinement: AtomicSchema | null
  fieldId: string | null
  brought?: boolean
  /** the field it started from until the two were parted, for as long as they may still come together again */
  had?: FieldSeat | undefined
}

/** a field of the form, and the place it had there */
export interface FieldSeat {
  readonly field: FieldDraft
  readonly at: number
  /** it came with the determination, and went with it */
  readonly brought: boolean
}

/** what feeds one calculator parameter */
export type BindingDraft =
  | { kind: 'constant'; value: unknown; draft?: ValueDraft }
  | { kind: 'recognition'; handle: string }

/** what a condition of a score table was set to, from before it was taken out of the table */
export interface ConditionSeat {
  readonly binding: BindingDraft
  readonly recognition?: RecognitionDraft
  /** the field it started from, and the place that had on the form */
  readonly field?: FieldDraft
  readonly at?: number
}

/** what a parameter was before the other way of giving it a value took its place */
export interface ParameterBefore {
  readonly determined?: Extract<BindingDraft, { kind: 'recognition' }> & {
    readonly recognition: RecognitionDraft
    /** it was asked on the form as well */
    readonly linked: boolean
  }
  readonly constant?: Extract<BindingDraft, { kind: 'constant' }>
}

/** one step of the review of a question, as the pen holds it */
export interface StageDraft {
  /**
   * This step's permanent name, saved with the policy and kept across edits.
   * Also what the editor holds it by while it is open: two identities for
   * one step is one more than a step can have.
   */
  key: string
  /** what the administrator calls the step; required before it joins a chain */
  label: string
  kind: 'roleAt' | 'nearestRole'
  nodeTypeId: string
  roleIds: string[]
  roleId: string
  /** one reviewer answers for the step, or every eligible one weighs in */
  participation: 'any' | 'all'
  /** which of the two routes this step belongs to; they share no steps */
  chain: 'normal' | 'escalation'
}

export type ScoringDraft =
  /** the same amount for every record, which the draft keeps as `fixedValue` */
  | { method: 'fixed' }
  /** worked out from what is known of each record */
  | {
      method: 'calculated'
      /** what the server stored, byte for byte; null once this pen wrote it */
      original: ScoringConfiguration | null
      calculator: { ref: string; config: unknown }
      recognitions: Record<string, RecognitionDraft>
      bindings: Record<string, BindingDraft>
      touched: boolean
      /** whether the chosen calculator's own editor has produced a configuration yet */
      configured: boolean
      /** conditions taken out of a score table, for as long as they may still come back */
      aside?: Readonly<Record<string, ConditionSeat>>
      /** what somebody set and took back again, by the parameter: it is there again when it is wanted */
      before?: Readonly<Record<string, ParameterBefore>>
      /** the parameters that were determined until nobody was asked anything any more */
      apart?: readonly string[]
    }
  /** written by a newer build: carried, never authored */
  | { method: 'unsupported'; original: unknown }

export interface Draft {
  title: string
  scoreGroupId: string
  description: string
  /** the clause of the rules this question scores by, word for word */
  basis: string
  maxEntries: string
  folding: 'sum' | 'max' | 'top-n'
  topN: string
  mode: Mode
  /** the two doors; both may stand open */
  participant: boolean
  administrative: boolean
  fields: FieldDraft[]
  summaryFieldIds: string[]
  fixedValue: string
  scoring: ScoringDraft
  stages: StageDraft[]
}

/** the calculator's contract as the server compiled it, once it has */
export interface Contract {
  readonly inputSchema: NormalizedInputSchema
  readonly form: {
    readonly valid: boolean
    readonly issues: readonly { readonly path: string; readonly reason: string }[]
  }
  readonly bindableFields: readonly {
    readonly fieldId: string
    readonly payloadKey: string
    readonly schema: unknown
    readonly always: boolean
  }[]
}

/**
 * A field's permanent name. The key is where the answer sits in a payload
 * and the id is what says it is still the same field next revision; they
 * are minted equal and never change. Not a counter: `f1` is a name the next
 * question would mint as well.
 */
export const nextKey = (): string =>
  `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** the permanent name of an option somebody adds, and its value until it is lent one */
export const nextOptionKey = (): string =>
  `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** a step's permanent name, saved with the policy */
export const nextStageId = (): string =>
  `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** the form without one of its fields, wherever else that field was named */
export const withoutField = (draft: Draft, fieldId: string): Draft => ({
  ...draft,
  fields: draft.fields.filter((one) => one.id !== fieldId),
  summaryFieldIds: draft.summaryFieldIds.filter((id) => id !== fieldId),
})

/** a handle for a determination nobody has saved yet */
export const handleFor = (parameter: string) => `draft:${parameter}`

export const blankField = (type: FieldType, key: string): FieldDraft => ({
  id: key,
  key,
  type,
  label: '',
  description: '',
  required: false,
  minLength: '',
  maxLength: '',
  pattern: '',
  min: '',
  max: '',
  inMaterialRange: false,
  maxScale: type === 'decimal' ? '2' : '',
  options: [],
  maxCount: '1',
  maxSizeMb: '',
  accept: '',
})

export const own = <T>(
  record: Readonly<Record<string, T>> | undefined,
  key: string,
): T | undefined => (record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined)

export const said = (value: unknown): string =>
  value === undefined || value === null ? '' : String(value)

/** the recognitions of a draft, keyed by handle, in the arithmetic's order */
export const recognitionRows = (
  draft: Draft,
  contract: Contract | null,
): readonly { parameter: string; handle: string; recognition: RecognitionDraft }[] => {
  if (draft.scoring.method !== 'calculated' || contract === null) return []
  const { bindings, recognitions } = draft.scoring
  return inputOrder(contract.inputSchema).flatMap((parameter) => {
    const binding = own(bindings, parameter)
    if (binding === undefined || binding.kind !== 'recognition') return []
    const recognition = own(recognitions, binding.handle)
    return recognition === undefined ? [] : [{ parameter, handle: binding.handle, recognition }]
  })
}

/** which determination a field is the filing side of, if any */
export const linkOf = (
  draft: Draft,
  contract: Contract | null,
  fieldId: string,
): { parameter: string; handle: string; recognition: RecognitionDraft } | undefined =>
  recognitionRows(draft, contract).find((row) => row.recognition.fieldId === fieldId)
