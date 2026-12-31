import { type AtomicSchema, inputOrder, kindOf } from '@qualy/value-schema'
import { FIXED_REF } from '../../../../scoring/configuration.ts'
import type { EditorProblem } from '../../editor/draft/problem.ts'
import { admittedSchemaOf, parameterSchemaOf, parameterTitle } from '../../editor/draft/schema.ts'
import {
  type FieldDraft,
  type FieldType,
  linkOf,
  own,
  recognitionRows,
} from '../../editor/draft/shape.ts'
import type { Question } from '../../editor/use-question.ts'
import {
  boundsWords,
  fieldBoundsWords,
  fieldTakesOf,
  takesOf,
  TYPE_LABEL,
} from '../../editor/words.ts'
import { tableIn } from '../../table/scoring.ts'
import * as m from '#messages'

// Who gives which value, as three lists: what the arithmetic takes, what of
// it is determined for each claim, and what is asked of whoever files one.

interface Row {
  readonly key: string
  readonly type: FieldType
  /** empty where nobody has named it yet */
  readonly name: string
  /** which values it takes, as far as a line has room for that */
  readonly says: string
  /** and all there is to say of it */
  readonly whole: string
  readonly problem: EditorProblem | undefined
}

export interface ParameterRow extends Row {
  readonly schema: AtomicSchema
  /** the determination that gives it its value; none for one with a value of its own */
  readonly handle: string | null
  /** and the field that one starts from */
  readonly fieldId: string | null
}

export interface JudgedRow extends Row {
  readonly parameter: string
  readonly fieldId: string | null
}

export interface FiledRow extends Row {
  readonly field: FieldDraft
  readonly required: boolean
  /** the determination it is the filing side of */
  readonly handle: string | null
  readonly parameter: string | null
}

export interface Lists {
  /** the question takes parameters at all: one amount does not */
  readonly given: boolean
  readonly parameters: readonly ParameterRow[]
  readonly judged: readonly JudgedRow[]
  readonly filed: readonly FiledRow[]
}

const saidOf = (type: FieldType, bounds: string, range?: string) => {
  const whole =
    bounds === '' || bounds === m.items_anyValue()
      ? TYPE_LABEL[type]()
      : type === 'text' || type === 'attachment'
        ? m.setup_kindAnd({ kind: TYPE_LABEL[type](), bounds })
        : bounds
  // between which two numbers says more than how many places there are after the point
  return { says: range ?? whole, whole }
}

const admits = (schema: AtomicSchema, locale: string) => {
  const type = kindOf(schema)
  return {
    type,
    ...saidOf(type, boundsWords(schema, locale), takesOf(schema, locale).range),
  }
}

export const listsOf = ({
  draft,
  contract,
  problems,
  locale,
}: Pick<Question, 'draft' | 'contract' | 'problems' | 'locale'>): Lists => {
  const { scoring, mode } = draft
  const about = (kind: string, name: string) =>
    problems.find(({ entity }) => {
      if (entity?.kind !== kind) return false
      return (
        (entity.kind === 'parameter' && entity.parameter === name) ||
        (entity.kind === 'recognition' && entity.handle === name) ||
        (entity.kind === 'field' && entity.key === name)
      )
    })
  const table = tableIn(scoring)
  /** a condition of a table that has no name yet goes by a stand-in */
  const named = (parameter: string) =>
    table?.axes.find(({ key }) => key === parameter)?.title.trim() === ''
      ? ''
      : parameterTitle(contract, parameter, locale)
  const calculated = scoring.method === 'calculated' ? scoring : null
  const parameters =
    calculated === null || contract === null
      ? []
      : inputOrder(contract.inputSchema).map((parameter): ParameterRow => {
          const schema = parameterSchemaOf(contract, parameter)!
          const binding = own(calculated.bindings, parameter)
          const handle = binding?.kind === 'recognition' ? binding.handle : null
          const fieldId = handle === null ? null : own(calculated.recognitions, handle)?.fieldId
          return {
            key: parameter,
            name: named(parameter),
            ...admits(schema, locale),
            schema,
            handle,
            fieldId: fieldId ?? null,
            problem: about('parameter', parameter),
          }
        })
  const rows = recognitionRows(draft, contract)
  const judged =
    mode !== 'review'
      ? []
      : rows.map(({ parameter, handle, recognition }): JudgedRow => ({
          key: handle,
          parameter,
          name: recognition.label.trim(),
          ...admits(admittedSchemaOf(recognition, parameterSchemaOf(contract, parameter)!), locale),
          fieldId: recognition.fieldId,
          problem: about('recognition', handle),
        }))
  const filed =
    mode === 'automatic'
      ? []
      : draft.fields.map((field): FiledRow => {
          const link = linkOf(draft, contract, field.id)
          const schema =
            link === undefined ? undefined : parameterSchemaOf(contract, link.parameter)
          return {
            key: field.id,
            field,
            name: field.label.trim(),
            ...(link === undefined || schema === undefined
              ? {
                  type: field.type,
                  ...saidOf(field.type, fieldBoundsWords(field), fieldTakesOf(field).range),
                }
              : admits(admittedSchemaOf(link.recognition, schema), locale)),
            required: field.required || (link !== undefined && mode === 'direct'),
            handle: link?.handle ?? null,
            parameter: link?.parameter ?? null,
            problem: about('field', field.key),
          }
        })
  return {
    given: scoring.method === 'calculated' && scoring.calculator.ref !== FIXED_REF,
    parameters,
    judged,
    filed,
  }
}
