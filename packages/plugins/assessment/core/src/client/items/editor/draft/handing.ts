import { kindOf } from '@qualy/value-schema'
import { tableIn } from '../../table/scoring.ts'
import { withConditionDetermined } from '../../table/conditions.ts'
import {
  admittedSchemaOf,
  fieldFromSchema,
  fieldTypeOf,
  freshRecognition,
  parameterSchemaOf,
} from './schema.ts'
import {
  blankField,
  type Contract,
  type Draft,
  type FieldDraft,
  handleFor,
  nextKey,
  own,
  type RecognitionDraft,
  recognitionRows,
  type ScoringDraft,
  withoutField,
} from './shape.ts'

// Who gives what the arithmetic takes: whoever sets the question up, once and
// for all; whoever reviews a claim, each time; and what the one who files it
// put down, which the reviewer starts from.
//
// Each of these is a tick somebody may take back, and what is taken back is
// there as it was when it is ticked again: the fixed value under a parameter
// that was determined for a while, the words and the range of a determination,
// the field that came with it and the place it had on the form. All of it is
// let go with the next save.

type Calculated = Extract<ScoringDraft, { method: 'calculated' }>

/** what the arithmetic takes, and the language its names are read in */
export interface Taken {
  readonly contract: Contract | null
  readonly locale: string
}

const calculatedIn = (draft: Draft): Calculated | null =>
  draft.scoring.method === 'calculated' ? draft.scoring : null

const without = <T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([one]) => one !== key))

const scored = (draft: Draft, next: Partial<Calculated>): Draft => {
  const scoring = calculatedIn(draft)
  return scoring === null ? draft : { ...draft, scoring: { ...scoring, ...next, touched: true } }
}

/** the parameter a determination feeds */
export const parameterFedBy = (draft: Draft, handle: string): string | undefined =>
  Object.entries(calculatedIn(draft)?.bindings ?? {}).find(
    ([, binding]) => binding.kind === 'recognition' && binding.handle === handle,
  )?.[0]

/** a field that was the filing side of a determination, as it is when it stands alone */
const alone = (
  field: FieldDraft,
  recognition: RecognitionDraft,
  parameter: string,
  { contract, locale }: Taken,
): FieldDraft => {
  const schema = parameterSchemaOf(contract, parameter)
  if (schema === undefined) return field
  // its own name and hint stay: it was never called by the determination's
  return {
    ...fieldFromSchema(admittedSchemaOf(recognition, schema), field, locale),
    label: field.label.trim() === '' ? recognition.label : field.label,
    description: field.description.trim() === '' ? recognition.description : field.description,
  }
}

/** the form without the filing side of a determination: gone with it, or left there by itself */
const parted = (draft: Draft, recognition: RecognitionDraft, parameter: string, taken: Taken) => {
  const at = draft.fields.findIndex(({ id }) => id === recognition.fieldId)
  if (at === -1) return { draft, had: recognition.had }
  const field = draft.fields[at]!
  const brought = recognition.brought === true
  return {
    draft: brought
      ? withoutField(draft, field.id)
      : {
          ...draft,
          fields: draft.fields.with(at, alone(field, recognition, parameter, taken)),
        },
    had: { field, at, brought },
  }
}

const isLinked = (draft: Draft, fieldId: string): boolean =>
  Object.values(calculatedIn(draft)?.recognitions ?? {}).some((one) => one.fieldId === fieldId)

/**
 * A determination asked on the form as well: by the field it had, by one that
 * is there under its name, or else by a new one.
 */
export const withFiling = (draft: Draft, handle: string, taken: Taken): Draft => {
  const scoring = calculatedIn(draft)
  const recognition = own(scoring?.recognitions, handle)
  const parameter = parameterFedBy(draft, handle)
  if (scoring === null || recognition === undefined || parameter === undefined) return draft
  const schema = parameterSchemaOf(taken.contract, parameter)
  if (recognition.fieldId !== null || schema === undefined) return draft
  const admitted = admittedSchemaOf(recognition, schema)
  const type = fieldTypeOf(kindOf(admitted))
  const { had } = recognition
  const free = (field: FieldDraft) => field.type === type && !isLinked(draft, field.id)
  const there =
    draft.fields.find((field) => field.id === had?.field.id && free(field)) ??
    draft.fields.find(
      (field) =>
        free(field) && field.label.trim() !== '' && field.label.trim() === recognition.label.trim(),
    )
  const seated = (fieldId: string, brought: boolean): Partial<Calculated> => ({
    recognitions: {
      ...scoring.recognitions,
      [handle]: { ...recognition, fieldId, brought, had: undefined },
    },
  })
  if (there !== undefined) {
    return scored(
      draft.mode === 'direct'
        ? {
            ...draft,
            fields: draft.fields.map((field) =>
              field.id === there.id ? { ...field, required: true } : field,
            ),
          }
        : draft,
      seated(there.id, false),
    )
  }
  const back = had?.brought === true && had.field.type === type ? had : undefined
  const field: FieldDraft = back?.field ?? {
    ...fieldFromSchema(admitted, blankField(type, nextKey()), taken.locale),
    label: recognition.label,
    description: recognition.description,
    required: true,
  }
  const at = back === undefined ? draft.fields.length : Math.min(back.at, draft.fields.length)
  return scored({ ...draft, fields: draft.fields.toSpliced(at, 0, field) }, seated(field.id, true))
}

/** and asked there no more: whoever determines it starts from nothing */
export const withoutFiling = (draft: Draft, handle: string, taken: Taken): Draft => {
  const recognition = own(calculatedIn(draft)?.recognitions, handle)
  const parameter = parameterFedBy(draft, handle)
  if (recognition === undefined || parameter === undefined) return draft
  const { draft: left, had } = parted(draft, recognition, parameter, taken)
  return scored(left, {
    recognitions: {
      ...calculatedIn(left)!.recognitions,
      [handle]: { ...recognition, fieldId: null, brought: false, had },
    },
  })
}

/** a parameter with one value for every claim */
export const asConstant = (draft: Draft, parameter: string, taken: Taken): Draft => {
  const scoring = calculatedIn(draft)
  const binding = own(scoring?.bindings, parameter)
  if (scoring === null || binding?.kind === 'constant') return draft
  const before = own(scoring.before ?? {}, parameter)
  const constant = before?.constant ?? { kind: 'constant' as const, value: undefined }
  const recognition = binding === undefined ? undefined : own(scoring.recognitions, binding.handle)
  if (binding === undefined || recognition === undefined) {
    return scored(draft, { bindings: { ...scoring.bindings, [parameter]: constant } })
  }
  const { draft: left, had } = parted(draft, recognition, parameter, taken)
  return scored(left, {
    recognitions: without(scoring.recognitions, binding.handle),
    bindings: { ...scoring.bindings, [parameter]: constant },
    before: {
      ...scoring.before,
      [parameter]: {
        determined: {
          ...binding,
          linked: recognition.fieldId !== null,
          recognition: { ...recognition, fieldId: null, brought: false, had },
        },
      },
    },
  })
}

/** a parameter that is settled for each claim, by whoever judges it or by what was filed */
export const asDetermined = (draft: Draft, parameter: string, taken: Taken): Draft => {
  const scoring = calculatedIn(draft)
  const binding = own(scoring?.bindings, parameter)
  if (scoring === null || binding?.kind === 'recognition') return draft
  const before = own(scoring.before ?? {}, parameter)
  const kept = {
    ...scoring.before,
    [parameter]: binding === undefined ? {} : { constant: binding },
  }
  const was = before?.determined
  // a condition of a table brings its field along from the start
  if (was === undefined && tableIn(scoring) !== null) {
    return withConditionDetermined(scored(draft, { before: kept }), parameter)
  }
  const handle = was?.handle ?? handleFor(parameter)
  const recognition = was?.recognition ?? freshRecognition(taken.contract, parameter, taken.locale)
  const next = scored(draft, {
    recognitions: { ...scoring.recognitions, [handle]: recognition },
    bindings: { ...scoring.bindings, [parameter]: { kind: 'recognition', handle } },
    before: kept,
  })
  return was?.linked === true || draft.mode === 'direct' ? withFiling(next, handle, taken) : next
}

/** every determination asked on the form: nobody judges a claim that counts as it is filed */
export const asDirect = (draft: Draft, taken: Taken): Draft => {
  const asked = recognitionRows(draft, taken.contract).reduce(
    (next, { handle }) => withFiling(next, handle, taken),
    draft,
  )
  const linked = new Set(
    Object.values(calculatedIn(asked)?.recognitions ?? {}).map(({ fieldId }) => fieldId),
  )
  return {
    ...asked,
    mode: 'direct',
    fields: asked.fields.map((field) =>
      linked.has(field.id) && !field.required ? { ...field, required: true } : field,
    ),
  }
}

/** nobody is asked anything: whatever was determined has a value of its own */
export const asAutomatic = (draft: Draft, taken: Taken): Draft => {
  const parameters = Object.entries(calculatedIn(draft)?.bindings ?? {}).flatMap(
    ([parameter, { kind }]) => (kind === 'recognition' ? [parameter] : []),
  )
  const next = parameters.reduce((so, parameter) => asConstant(so, parameter, taken), draft)
  return {
    ...(parameters.length === 0 ? next : scored(next, { apart: parameters })),
    mode: 'automatic',
  }
}

/** and what was determined before that is again */
export const fromAutomatic = (draft: Draft, mode: 'review' | 'direct', taken: Taken): Draft => {
  const apart = calculatedIn(draft)?.apart ?? []
  const open = { ...draft, mode }
  const next = apart.reduce(
    (so, parameter) => asDetermined(so, parameter, taken),
    apart.length === 0 ? open : scored(open, { apart: [] }),
  )
  return mode === 'direct' ? asDirect(next, taken) : next
}

/**
 * A question whose arithmetic takes other things than it did, as another
 * version of a formula may: what is asked for no more is let go with whatever
 * stood for it, and what is new waits for a value.
 */
export const fittedTo = (draft: Draft, taken: Taken & { readonly contract: Contract }): Draft => {
  const scoring = calculatedIn(draft)
  if (scoring === null) return draft
  const { properties } = taken.contract.inputSchema
  const gone = Object.keys(scoring.bindings).filter((one) => !Object.hasOwn(properties, one))
  const missing = Object.keys(properties).filter((one) => !Object.hasOwn(scoring.bindings, one))
  if (gone.length + missing.length === 0) return draft
  const left = gone.reduce((so, parameter) => {
    const was = calculatedIn(so)!
    const binding = own(was.bindings, parameter)
    if (binding?.kind === 'constant') {
      return scored(so, {
        bindings: without(was.bindings, parameter),
        before: { ...was.before, [parameter]: { constant: binding } },
      })
    }
    const now = asConstant(so, parameter, taken)
    return scored(now, { bindings: without(calculatedIn(now)!.bindings, parameter) })
  }, draft)
  return missing.reduce((so, parameter) => {
    const was = calculatedIn(so)?.before?.[parameter]?.determined
    // one that was determined before it went is determined when it returns
    return was === undefined ? asConstant(so, parameter, taken) : asDetermined(so, parameter, taken)
  }, left)
}
