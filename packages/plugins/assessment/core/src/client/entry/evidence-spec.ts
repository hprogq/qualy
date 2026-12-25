// A form's fields as its item has them, and what is answered in them. Apart
// from the form that draws them (EvidenceForm.tsx), so what only works
// something out from them does not take the drawing along.

export interface EvidenceFieldSpec {
  /** what this field is called across versions of the form; older forms have none */
  readonly id?: string
  readonly key: string
  readonly type: 'text' | 'date' | 'integer' | 'decimal' | 'choice' | 'boolean' | 'attachment'
  readonly label: string
  /** the administrator's words under the field on how to fill it in */
  readonly description?: string
  readonly required?: boolean
  readonly minLength?: number
  readonly maxLength?: number
  readonly pattern?: string
  /** integer bounds arrive as numbers; date and decimal bounds as strings */
  readonly min?: string | number
  readonly max?: string | number
  /** date only: whether the round's material window binds this field too */
  readonly inMaterialRange?: boolean
  readonly maxScale?: number
  readonly options?: readonly EvidenceChoiceOptionSpec[]
  readonly maxCount?: number
  /** the largest one file may be; the round's own rule, in bytes */
  readonly maxFileBytes?: number
  readonly accept?: readonly string[]
}

/** one option as the form receives it; a retired one keeps its words and is not offered */
export interface EvidenceChoiceOptionSpec {
  readonly id?: string
  readonly value: string
  readonly label: string
  readonly enabled?: boolean
}

/** a form's answers, by the key of each field */
export type EvidencePayload = Record<string, string | number | boolean | readonly string[]>
