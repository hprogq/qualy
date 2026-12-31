import { type AtomicSchema, kindOf } from '@qualy/value-schema'
import { admittedSchemaOf, parameterSchemaOf } from '../editor/draft/schema.ts'
import {
  type Contract,
  type Draft,
  type FieldDraft,
  type FieldType,
  linkOf,
  recognitionRows,
} from '../editor/draft/shape.ts'
import { boundsWords, fieldBoundsWords, TYPE_LABEL } from '../editor/words.ts'
import * as m from '#messages'

// What a question asks for and what is settled about it, each in a line: what
// it is called, which kind it is, and which values it takes.

export interface AskedLine {
  readonly key: string
  readonly type: FieldType
  readonly label: string
  readonly required: boolean
  /** which values it takes, in as few words as a line has room for */
  readonly says: string
  /** and all of them, where those are fewer */
  readonly whole: string
  /** the same for a field and the determination that starts from it */
  readonly link: string | null
}

/** as many letters of its options as a line has room for */
const ROOM = 26

const saidOf = (type: FieldType, bounds: string, options: readonly string[]) => {
  const whole = bounds === '' || bounds === m.items_anyValue() ? TYPE_LABEL[type]() : bounds
  return {
    whole,
    says:
      type === 'choice' && whole.length > ROOM && options.length > 1
        ? m.question_optionsMany({ first: options[0]!, count: options.length })
        : whole,
  }
}

const optionsOf = (field: FieldDraft): readonly string[] =>
  field.options.filter(({ enabled }) => enabled).map(({ label, value }) => label.trim() || value)

const admits = (schema: AtomicSchema, locale: string) => {
  const type = kindOf(schema)
  const words = boundsWords(schema, locale)
  return { type, ...saidOf(type, words, words.split(m.items_listSeparator())) }
}

/** what is asked of whoever files, in the order of the form */
export const filedLines = (
  draft: Draft,
  contract: Contract | null,
  locale: string,
): readonly AskedLine[] =>
  draft.mode === 'automatic'
    ? []
    : draft.fields.map((field): AskedLine => {
        const link = linkOf(draft, contract, field.id)
        const parameter =
          link === undefined ? undefined : parameterSchemaOf(contract, link.parameter)
        const said =
          link === undefined || parameter === undefined
            ? {
                type: field.type,
                ...saidOf(field.type, fieldBoundsWords(field), optionsOf(field)),
              }
            : admits(admittedSchemaOf(link.recognition, parameter), locale)
        return {
          key: field.id,
          label: field.label.trim(),
          required: field.required || (link !== undefined && draft.mode === 'direct'),
          link: link === undefined ? null : field.id,
          ...said,
        }
      })

/** and what whoever judges a claim settles about it, in the order of the arithmetic */
export const judgedLines = (
  draft: Draft,
  contract: Contract | null,
  locale: string,
): readonly AskedLine[] =>
  draft.mode !== 'review'
    ? []
    : recognitionRows(draft, contract).flatMap(({ parameter, handle, recognition }) => {
        const schema = parameterSchemaOf(contract, parameter)
        return schema === undefined
          ? []
          : [
              {
                key: handle,
                label: recognition.label.trim(),
                required: false,
                link: recognition.fieldId,
                ...admits(admittedSchemaOf(recognition, schema), locale),
              },
            ]
      })
