import {
  DATE_MAXIMUM,
  DATE_MINIMUM,
  DECIMAL_FORMAT,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  ENUM_LABELS,
  I18N,
  INPUT_ORDER,
  IN_MATERIAL_RANGE,
  MAX_SCALE,
  canonicalDecimal,
  inputOrder,
  kindOf,
  normalizeInputSchema,
  type AtomicKind,
  type AtomicSchema,
  type ChoiceSchema,
  type DateSchema,
  type DecimalSchema,
  type IntegerSchema,
  type NormalizedInputSchema,
  type TextSchema,
} from '@qualy/value-schema'
import { FORMULA_NAME } from '../../language/index.ts'
import { keptParameterIssues } from '../../parameter-issues.ts'
import { parameterWordIssues } from '../../parameter-words.ts'
import { newKey, type DraftExample } from '../draft/content.ts'

// One parameter as somebody fills it in, and the way from there to the schema
// a formula keeps and back.
//
// A form holds what is typed: a bound that is no number yet, an option nobody
// named. Nothing of that reaches the formula, whose parameters are always ones
// a program can be compiled for; the form is held against the very rules the
// library holds them to, and says each of them at the field it is about.

export interface OptionForm {
  readonly key: string
  readonly label: string
  readonly name: string
  /** what it was called before, so that the examples can follow */
  readonly was: string | null
}

export interface ParameterForm {
  readonly title: string
  readonly name: string
  readonly kind: AtomicKind
  readonly hint: string
  readonly options: readonly OptionForm[]
  /** the bounds of a number as they are typed; empty for none */
  readonly least: string
  readonly most: string
  readonly places: string
  readonly shortest: string
  readonly longest: string
  readonly pattern: string
  readonly earliest: string
  readonly latest: string
  readonly inMaterialRange: boolean
}

/** where in the form a problem is said; an option's fields go by its key */
export type FormField =
  | Exclude<keyof ParameterForm, 'kind' | 'inMaterialRange'>
  | `label:${string}`
  | `name:${string}`
  /** the formula as a whole: too many parameters, or too much in them */
  | 'all'

const OUTERMOST = Number.MAX_SAFE_INTEGER

const EMPTY: ParameterForm = {
  title: '',
  name: '',
  kind: 'choice',
  hint: '',
  options: [],
  least: '',
  most: '',
  places: '2',
  shortest: '',
  longest: '',
  pattern: '',
  earliest: '',
  latest: '',
  inMaterialRange: false,
}

/** a new one, with two options to name where it is a choice */
export const blankForm = (): ParameterForm => [0, 1].reduce((form) => withOption(form), EMPTY)

const bound = (value: number): string => (Math.abs(value) === OUTERMOST ? '' : String(value))
const typed = (value: string | number | undefined): string =>
  value === undefined ? '' : `${value}`

export const formOf = (name: string, schema: AtomicSchema): ParameterForm => {
  const said = { ...EMPTY, name, title: schema.title ?? '', hint: schema.description ?? '' }
  const kind = kindOf(schema)
  switch (kind) {
    case 'choice': {
      const { enum: options, [ENUM_LABELS]: labels = {} } = schema as ChoiceSchema
      return {
        ...said,
        kind,
        options: options.map((option) => ({
          key: newKey(),
          label: labels[option] ?? '',
          name: option,
          was: option,
        })),
      }
    }
    case 'integer': {
      const { minimum, maximum } = schema as IntegerSchema
      return { ...said, kind, least: bound(minimum), most: bound(maximum) }
    }
    case 'decimal': {
      const decimal = schema as DecimalSchema
      return {
        ...said,
        kind,
        least: typed(decimal[DECIMAL_MINIMUM]),
        most: typed(decimal[DECIMAL_MAXIMUM]),
        places: typed(decimal[MAX_SCALE]),
      }
    }
    case 'text': {
      const { minLength, maxLength, pattern } = schema as TextSchema
      return {
        ...said,
        kind,
        shortest: typed(minLength),
        longest: typed(maxLength),
        pattern: pattern ?? '',
      }
    }
    case 'date': {
      const date = schema as DateSchema
      return {
        ...said,
        kind,
        earliest: typed(date[DATE_MINIMUM]),
        latest: typed(date[DATE_MAXIMUM]),
        inMaterialRange: date[IN_MATERIAL_RANGE] === true,
      }
    }
    case 'boolean':
      return { ...said, kind }
  }
}

/** a name for the source out of the words for people, where those are ones it can take */
const nameFrom = (words: string): string => {
  const name = words
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[_0-9]+|_+$/g, '')
  return FORMULA_NAME.test(name) ? name : ''
}

const firstFree = (name: string, taken: ReadonlySet<string>): string => {
  if (!taken.has(name)) return name
  for (let number = 2; ; number += 1) {
    if (!taken.has(`${name}_${number}`)) return `${name}_${number}`
  }
}

const BY_KIND: Readonly<Record<AtomicKind, string>> = {
  choice: 'level',
  integer: 'count',
  decimal: 'amount',
  boolean: 'confirmed',
  text: 'text',
  date: 'day',
}

/** what to call it in the source until its author says otherwise */
export const suggestedName = (
  { title, kind }: Pick<ParameterForm, 'title' | 'kind'>,
  parameters: NormalizedInputSchema,
): string =>
  firstFree(nameFrom(title) || BY_KIND[kind], new Set(Object.keys(parameters.properties)))

/** the same for an option among the others of its parameter */
export const suggestedOption = (label: string, others: readonly OptionForm[]): string =>
  nameFrom(label) !== ''
    ? firstFree(nameFrom(label), new Set(others.map(({ name }) => name)))
    : (['option_1', ...others.map((_, index) => `option_${index + 2}`)].find(
        (name) => !others.some((one) => one.name === name),
      ) ?? '')

/** the same parameter as one of another kind, which is held to nothing yet */
export const asKind = (form: ParameterForm, kind: AtomicKind): ParameterForm => {
  const next = { ...form, kind }
  return kind === 'choice' && form.options.length === 0 ? withOption(withOption(next)) : next
}

/** what a line added to the table begins with: most of what a rule is told is an amount */
export const plainForm = (parameters: NormalizedInputSchema): ParameterForm => {
  const form = { ...EMPTY, kind: 'decimal' as const }
  return { ...form, name: suggestedName(form, parameters) }
}

export const withOption = (form: ParameterForm): ParameterForm => ({
  ...form,
  options: [
    ...form.options,
    { key: newKey(), label: '', name: suggestedOption('', form.options), was: null },
  ],
})

const wholeNumber = (text: string): number | null =>
  /^-?\d+$/.test(text.trim()) ? Number(text) : null

/** the schema of what is filled in, and the fields that say nothing a schema can hold */
const read = (
  form: ParameterForm,
): { readonly schema: AtomicSchema; readonly unread: readonly [FormField, string][] } => {
  const unread: [FormField, string][] = []
  const number = <T>(
    field: FormField,
    text: string,
    of: (text: string) => T | null,
    why: string,
  ) => {
    if (text.trim() === '') return undefined
    const value = of(text.trim())
    if (value === null) unread.push([field, why])
    return value ?? undefined
  }
  const whole = (field: FormField, text: string) =>
    number(field, text, wholeNumber, 'not-an-integer')
  const decimal = (field: FormField, text: string) =>
    number(field, text, canonicalDecimal, 'not-a-decimal')
  const words = {
    ...(form.title.trim() === '' ? {} : { title: form.title.trim() }),
    ...(form.hint.trim() === '' ? {} : { description: form.hint.trim() }),
  }
  const given = <K extends string, V>(key: K, value: V | undefined) =>
    (value === undefined ? {} : { [key]: value }) as { [P in K]?: V }

  const schema = (): AtomicSchema => {
    switch (form.kind) {
      case 'choice':
        return {
          type: 'string',
          enum: form.options.map(({ name }) => name.trim()),
          [ENUM_LABELS]: Object.fromEntries(
            form.options
              .filter(({ label }) => label.trim() !== '')
              .map(({ name, label }) => [name.trim(), label.trim()]),
          ),
          ...words,
        }
      case 'integer':
        return {
          type: 'integer',
          minimum: whole('least', form.least) ?? -OUTERMOST,
          maximum: whole('most', form.most) ?? OUTERMOST,
          ...words,
        }
      case 'decimal':
        return {
          type: 'string',
          format: DECIMAL_FORMAT,
          // none at all is as wrong as one that is no number
          [MAX_SCALE]: whole('places', form.places) ?? (form.places.trim() === '' ? -1 : 0),
          ...given(DECIMAL_MINIMUM, decimal('least', form.least)),
          ...given(DECIMAL_MAXIMUM, decimal('most', form.most)),
          ...words,
        }
      case 'text':
        return {
          type: 'string',
          ...given('minLength', whole('shortest', form.shortest)),
          ...given('maxLength', whole('longest', form.longest)),
          ...given('pattern', form.pattern === '' ? undefined : form.pattern),
          ...words,
        }
      case 'date':
        return {
          type: 'string',
          format: 'date',
          ...given(DATE_MINIMUM, form.earliest === '' ? undefined : form.earliest),
          ...given(DATE_MAXIMUM, form.latest === '' ? undefined : form.latest),
          ...given(IN_MATERIAL_RANGE, form.inMaterialRange ? true : undefined),
          ...words,
        }
      case 'boolean':
        return { type: 'boolean', ...words }
    }
  }
  return { schema: schema(), unread }
}

const AT: Readonly<Record<string, FormField>> = {
  title: 'title',
  description: 'hint',
  minimum: 'least',
  maximum: 'most',
  [DECIMAL_MINIMUM]: 'least',
  [DECIMAL_MAXIMUM]: 'most',
  [MAX_SCALE]: 'places',
  minLength: 'shortest',
  maxLength: 'longest',
  pattern: 'pattern',
  [DATE_MINIMUM]: 'earliest',
  [DATE_MAXIMUM]: 'latest',
  enum: 'options',
}

const entriesOf = (
  parameters: NormalizedInputSchema,
): readonly (readonly [string, AtomicSchema])[] =>
  inputOrder(parameters).map((name) => [name, parameters.properties[name]!])

const asInput = (entries: readonly (readonly [string, AtomicSchema])[]) => ({
  type: 'object' as const,
  additionalProperties: false as const,
  properties: Object.fromEntries(entries),
  required: entries.map(([name]) => name),
  [INPUT_ORDER]: entries.map(([name]) => name),
})

/** the parameters with this one among them, in the place it had or last */
const placed = (
  parameters: NormalizedInputSchema,
  was: string | null,
  name: string,
  schema: AtomicSchema,
) =>
  asInput(
    was === null
      ? [...entriesOf(parameters), [name, schema]]
      : entriesOf(parameters).map((entry) => (entry[0] === was ? [name, schema] : entry)),
  )

/**
 * What the form comes to: the parameters with it, or what is to be corrected.
 * `was` is the name it had, null for a new one.
 */
export const settle = (
  form: ParameterForm,
  parameters: NormalizedInputSchema,
  was: string | null,
  /** its words may still be missing, which a draft can be saved with and not published */
  wordless = false,
):
  | { readonly name: string; readonly parameters: NormalizedInputSchema }
  | { readonly problems: ReadonlyMap<FormField, string> } => {
  const problems = new Map<FormField, string>()
  const say = (field: FormField, reason: string) => {
    if (!problems.has(field)) problems.set(field, reason)
  }
  const name = form.name.trim()
  if (name !== was && Object.hasOwn(parameters.properties, name))
    say('name', 'parameter-name-taken')
  // told apart by their names, options that share one have to be settled first
  if (form.kind === 'choice') {
    const seen = new Set<string>()
    for (const option of form.options) {
      const called = option.name.trim()
      if (!FORMULA_NAME.test(called)) say(`name:${option.key}`, 'formula-name-invalid')
      else if (seen.has(called)) say(`name:${option.key}`, 'choice-duplicate')
      seen.add(called)
    }
  }
  const { schema, unread } = read(form)
  for (const [field, reason] of unread) say(field, reason)

  if (problems.size === 0) {
    const input = placed(parameters, was, name, schema)
    const path = `properties.${name}`
    const issues = keptParameterIssues(input)
    // without its words a parameter can be saved, but never be published
    const spoken =
      issues.length === 0 && !wordless ? parameterWordIssues(normalizeInputSchema(input)) : []
    for (const { path: at, reason } of [...issues, ...spoken]) {
      if (at === path) {
        if (reason === 'bounds-inverted') say(form.kind === 'text' ? 'longest' : 'most', reason)
        else say('name', reason)
      } else if (at.startsWith(`${path}.`)) {
        const [key = '', ...rest] = at.slice(path.length + 1).split('.')
        const option = form.options.find(({ name: called }) => called.trim() === rest.join('.'))
        if (key === ENUM_LABELS && option !== undefined) say(`label:${option.key}`, reason)
        else say(AT[key] ?? 'name', reason)
      } else if (!at.startsWith('properties.')) say('all', reason)
      // it is the later of the two that is found, and this may be the other
      else if (reason === 'parameter-title-duplicate') {
        const [, other = ''] = at.split('.')
        if (parameters.properties[other]?.title?.trim() === form.title.trim()) say('title', reason)
      }
    }
    if (problems.size === 0) return { name, parameters: normalizeInputSchema(input) }
  }
  return { problems }
}

export const withoutParameter = (
  parameters: NormalizedInputSchema,
  name: string,
): NormalizedInputSchema =>
  normalizeInputSchema(asInput(entriesOf(parameters).filter(([one]) => one !== name)))

export const reordered = <T>(list: readonly T[], from: number, to: number): readonly T[] => {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export const withOrder = (
  parameters: NormalizedInputSchema,
  from: number,
  to: number,
): NormalizedInputSchema =>
  normalizeInputSchema(asInput(reordered(entriesOf(parameters), from, to)))

/** a parameter once more, right under it, by names of its own */
export const withCopy = (
  parameters: NormalizedInputSchema,
  of: string,
): { readonly parameters: NormalizedInputSchema; readonly copy: string } => {
  const entries = entriesOf(parameters)
  const at = entries.findIndex(([name]) => name === of)
  const [, schema] = entries[at]!
  // rank_2 after rank, and rank_3 after both
  const [, stem = of] = /^(.*?)(?:_\d+)?$/.exec(of) ?? []
  const copy = firstFree(stem, new Set([stem, ...Object.keys(parameters.properties)]))
  const titles = new Set(entries.map(([, one]) => one.title?.trim() ?? ''))
  const title = schema.title?.trim() ?? ''
  let number = 2
  while (titles.has(`${title} ${String(number)}`)) number += 1
  // what it is called in another language would be the name of two of them
  const { [I18N]: i18n = {}, ...rest } = schema
  const words = Object.entries(i18n).flatMap(([locale, { title: _title, ...entry }]) =>
    Object.keys(entry).length === 0 ? [] : [[locale, entry] as const],
  )
  const twin = {
    ...rest,
    ...(title === '' ? {} : { title: `${title} ${String(number)}` }),
    ...(words.length === 0 ? {} : { [I18N]: Object.fromEntries(words) }),
  } as AtomicSchema
  return {
    copy,
    parameters: normalizeInputSchema(
      asInput([...entries.slice(0, at + 1), [copy, twin], ...entries.slice(at + 1)]),
    ),
  }
}

/**
 * The examples after a parameter got another name, or its options did. What an
 * example says is still what it said; a value that no longer fits stays to be
 * corrected.
 */
export const followRename = (
  examples: readonly DraftExample[],
  was: string,
  name: string,
  options: readonly OptionForm[],
): readonly DraftExample[] => {
  const renamed = new Map(
    options.flatMap(({ was: before, name: now }) =>
      before === null || before === now.trim() ? [] : [[before, now.trim()] as const],
    ),
  )
  if (was === name && renamed.size === 0) return examples
  return examples.map((example) => {
    if (!Object.hasOwn(example.input, was)) return example
    const value = example.input[was]
    return {
      ...example,
      input: Object.fromEntries(
        Object.entries(example.input).map(([key, one]) =>
          key === was
            ? [name, typeof value === 'string' ? (renamed.get(value) ?? value) : value]
            : [key, one],
        ),
      ),
    }
  })
}

/** the examples without what they said of a parameter that is gone */
export const followRemoval = (
  examples: readonly DraftExample[],
  name: string,
): readonly DraftExample[] =>
  examples.map((example) =>
    Object.hasOwn(example.input, name)
      ? {
          ...example,
          input: Object.fromEntries(Object.entries(example.input).filter(([key]) => key !== name)),
        }
      : example,
  )
