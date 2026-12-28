import {
  type AtomicKind,
  type AtomicSchema,
  choiceLabel,
  displayDescription,
  displayTitle,
  kindOf,
} from '@qualy/value-schema'
import type { ClaimField, Determination } from './claim.ts'
import { PROMPT_LOCALE } from './words.ts'

// The fields of a question as a model is told of them, each under a short
// name an answer can refer to it by.

/** everything a question names a value by: the filed fields, then what a reviewer settles by themselves */
export interface Asked {
  readonly key: string
  readonly schema: AtomicSchema
  readonly field: ClaimField | null
  /** the determination this value is proposed for */
  readonly determination: Determination | null
}

/** whole numbers and others are one kind of thing to whoever reads them */
const familyOf = (schema: AtomicSchema) => {
  const kind = kindOf(schema)
  return kind === 'integer' ? 'decimal' : kind
}

/** the fields of a question in their order, each with what a reviewer settles of it, and what else they settle */
export const askedOf = ({
  fields,
  determinations,
}: {
  readonly fields: readonly (Omit<ClaimField, 'value'> & { readonly value?: unknown })[]
  readonly determinations: readonly Determination[]
}): readonly Asked[] => {
  const taken = new Set<string>()
  const filed = fields.map((field, n): Asked => {
    const determination =
      determinations.find(
        ({ from, schema }) => from === field.key && familyOf(schema) === familyOf(field.schema),
      ) ?? null
    if (determination) taken.add(determination.id)
    return {
      key: `f${n + 1}`,
      schema: field.schema,
      field: { ...field, value: field.value },
      determination,
    }
  })
  const settled = determinations
    .filter(({ id }) => !taken.has(id))
    .map((determination, n): Asked => ({
      key: `d${n + 1}`,
      schema: determination.schema,
      field: null,
      determination,
    }))
  return [...filed, ...settled]
}

/**
 * Whether what was filed as words is a number of something: letters and
 * figures with a few strokes between them. One figure off is another one,
 * which nobody who understands words would say of them.
 */
export const isCode = (value: unknown): boolean => {
  // with a space in it, it is words with a year behind them as often as not
  const code = String(value ?? '').trim()
  return /^[a-z0-9][a-z0-9./#_-]{3,}$/i.test(code) && (code.match(/\d/g)?.length ?? 0) >= 3
}

const KINDS: Readonly<Record<AtomicKind, string>> = {
  text: '文字',
  integer: '数字',
  decimal: '数字',
  choice: '选项',
  boolean: '是或否',
  date: '日期',
}

const optionsOf = (schema: AtomicSchema): readonly string[] =>
  'enum' in schema ? schema.enum.map((value) => choiceLabel(schema, value, PROMPT_LOCALE)) : []

const kindSaid = ({ schema, field }: Asked): string => {
  const kind = kindOf(schema)
  if (kind === 'choice') return `${KINDS.choice}：${optionsOf(schema).join('、')}`
  return kind === 'text' && field && isCode(field.value) ? '编号' : KINDS[kind]
}

/** each on a line of its own: what it is called, what may be in it, and what is said beside it */
export const fieldsSaid = (asked: readonly Asked[]): string =>
  asked
    .map((one) => {
      const title = displayTitle(one.schema, one.field?.key ?? one.key, PROMPT_LOCALE)
      // what is said to whoever files, and to whoever determines it
      const help = [one.schema, one.determination?.schema]
        .flatMap((schema) => (schema && displayDescription(schema, PROMPT_LOCALE)) || [])
        .filter((said, n, all) => all.indexOf(said) === n)
        .join('；')
      return `- ${one.key} ${title}（${kindSaid(one)}${help ? `，${help}` : ''}）`
    })
    .join('\n')
