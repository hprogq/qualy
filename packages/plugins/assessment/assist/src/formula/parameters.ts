import { isDeepStrictEqual } from 'node:util'
import { Schema as S } from 'effect'
import { boundedText, trimmedName } from '@qualy/api-kit/schema'
import {
  DATE_MAXIMUM,
  DATE_MINIMUM,
  DECIMAL_FORMAT,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  ENUM_LABELS,
  INPUT_ORDER,
  IN_MATERIAL_RANGE,
  MAX_SCALE,
  PROFILE_LIMITS,
  canonicalDecimal,
  choiceLabel,
  declaredTitle,
  displayDescription,
  inputOrder,
  kindOf,
  type AtomicKind,
  type AtomicSchema,
  type ChoiceSchema,
  type DateSchema,
  type DecimalSchema,
  type InputSchema,
  type IntegerSchema,
  type TextSchema,
} from '@qualy/value-schema'

// What a formula has to be told, the way a model says it and is told it: a
// list in the order people fill it in, every one of them named as the source
// names it. What is kept is a schema, and it is worked out from this here.

const NAME = 'lower-case English words and digits joined by single underscores, such as award_level'

const details = {
  options: S.Array(S.Struct({ value: boundedText(64), label: trimmedName(255) }))
    .check(S.isMaxLength(PROFILE_LIMITS.choiceOptions))
    .annotate({
      description: `For a choice: what the source calls each one, written like a name, and its label for people.`,
    }),
  least: S.Finite.annotate({ description: 'For an integer or a decimal: the least it may be.' }),
  most: S.Finite.annotate({ description: 'For an integer or a decimal: the most it may be.' }),
  places: S.Int.annotate({
    description: 'For a decimal: how many decimal places it may have. Left out: 2.',
  }),
  minLength: S.Int.annotate({ description: 'For a text: the fewest characters it may have.' }),
  maxLength: S.Int.annotate({ description: 'For a text: the most characters it may have.' }),
  pattern: boundedText(1_000).annotate({
    description:
      'For a text: a regular expression it has to match, in RE2, without lookaround or backreferences.',
  }),
  earliest: S.String.annotate({
    description: 'For a date: the first day it may be, such as 2026-09-01.',
  }),
  latest: S.String.annotate({ description: 'For a date: the last day it may be.' }),
  inMaterialPeriod: S.Boolean.annotate({
    description: 'For a date that has to lie within the period the batch is about.',
  }),
}
type Detail = keyof typeof details

const optional = {
  options: S.optional(details.options),
  least: S.optional(details.least),
  most: S.optional(details.most),
  places: S.optional(details.places),
  minLength: S.optional(details.minLength),
  maxLength: S.optional(details.maxLength),
  pattern: S.optional(details.pattern),
  earliest: S.optional(details.earliest),
  latest: S.optional(details.latest),
  inMaterialPeriod: S.optional(details.inMaterialPeriod),
} satisfies Record<Detail, unknown>

/** what may be said about each, beside its name, its words and its type */
const DETAILS: Readonly<Record<AtomicKind, readonly Detail[]>> = {
  choice: ['options'],
  integer: ['least', 'most'],
  decimal: ['least', 'most', 'places'],
  boolean: [],
  text: ['minLength', 'maxLength', 'pattern'],
  date: ['earliest', 'latest', 'inMaterialPeriod'],
}
const type = S.Literals(['choice', 'integer', 'decimal', 'boolean', 'text', 'date'])

export const Parameter = S.Struct({
  name: boundedText(PROFILE_LIMITS.parameterNameLength).annotate({
    description: `What the source calls it: ${NAME}.`,
  }),
  title: trimmedName(100).annotate({
    description: 'What people call it, in their language and in the words of the rule.',
  }),
  type,
  hint: S.optional(
    boundedText(500).annotate({
      description: 'How to tell its value, where the title does not say so already.',
    }),
  ),
  ...optional,
})
export type Parameter = typeof Parameter.Type

export const Parameters = S.Array(Parameter).check(S.isMaxLength(PROFILE_LIMITS.inputParameters))

/** the same as it is told: a draft may have some that nobody has named for people yet */
export const SaidParameter = S.Struct({
  ...Parameter.fields,
  name: S.String,
  title: S.optional(S.String),
  hint: S.optional(S.String),
  options: S.optional(S.Array(S.Struct({ value: S.String, label: S.String }))),
  pattern: S.optional(S.String),
})
export type SaidParameter = typeof SaidParameter.Type

/** what is said of it, without what is not */
const present = <Parts extends object>(parts: Parts) =>
  Object.fromEntries(Object.entries(parts).filter(([, value]) => value !== undefined)) as {
    [Part in keyof Parts]?: NonNullable<Parts[Part]>
  }

/** how many decimal places there are where nothing is said of it: a cent's worth */
const PLACES = 2
const spelled = (bound: number | undefined): string | undefined =>
  bound === undefined ? undefined : (canonicalDecimal(String(bound)) ?? String(bound))

const schemaOf = (given: Parameter): AtomicSchema => {
  switch (given.type) {
    case 'boolean':
      return { type: 'boolean' }
    case 'integer':
      // every integer has bounds; the widest there are stand for none
      return {
        type: 'integer',
        minimum: given.least ?? Number.MIN_SAFE_INTEGER,
        maximum: given.most ?? Number.MAX_SAFE_INTEGER,
      }
    case 'decimal':
      return {
        type: 'string',
        format: DECIMAL_FORMAT,
        [MAX_SCALE]: given.places ?? PLACES,
        ...present({
          [DECIMAL_MINIMUM]: spelled(given.least),
          [DECIMAL_MAXIMUM]: spelled(given.most),
        }),
      }
    case 'text': {
      const { minLength, maxLength, pattern } = given
      return { type: 'string', ...present({ minLength, maxLength, pattern }) }
    }
    case 'date':
      return {
        type: 'string',
        format: 'date',
        ...present({
          [DATE_MINIMUM]: given.earliest,
          [DATE_MAXIMUM]: given.latest,
          [IN_MATERIAL_RANGE]: given.inMaterialPeriod || undefined,
        }),
      }
    case 'choice': {
      const options = given.options ?? []
      return {
        type: 'string',
        enum: options.map(({ value }) => value),
        [ENUM_LABELS]: Object.fromEntries(options.map(({ value, label }) => [value, label])),
      }
    }
  }
}

const bound = (value: number, none: number): number | undefined =>
  value === none ? undefined : value

const detailsOf = (schema: AtomicSchema): Partial<Pick<Parameter, Detail>> => {
  switch (kindOf(schema)) {
    case 'boolean':
      return {}
    case 'integer': {
      const { minimum, maximum } = schema as IntegerSchema
      return {
        least: bound(minimum, Number.MIN_SAFE_INTEGER),
        most: bound(maximum, Number.MAX_SAFE_INTEGER),
      }
    }
    case 'decimal': {
      const bounds = schema as DecimalSchema
      const { [DECIMAL_MINIMUM]: least, [DECIMAL_MAXIMUM]: most } = bounds
      return {
        least: least === undefined ? undefined : Number(least),
        most: most === undefined ? undefined : Number(most),
        places: bounds[MAX_SCALE],
      }
    }
    case 'text': {
      const { minLength, maxLength, pattern } = schema as TextSchema
      return { minLength, maxLength, pattern }
    }
    case 'date': {
      const bounds = schema as DateSchema
      return {
        earliest: bounds[DATE_MINIMUM],
        latest: bounds[DATE_MAXIMUM],
        inMaterialPeriod: bounds[IN_MATERIAL_RANGE] || undefined,
      }
    }
    case 'choice': {
      const choice = schema as ChoiceSchema
      return {
        options: choice.enum.map((value) => ({ value, label: choiceLabel(choice, value, '') })),
      }
    }
  }
}

const saidOf = (name: string, schema: AtomicSchema): SaidParameter => ({
  name,
  type: kindOf(schema),
  ...present({
    title: declaredTitle(schema, ''),
    hint: displayDescription(schema, ''),
    ...detailsOf(schema),
  }),
})

export const saidParameters = (parameters: InputSchema): readonly SaidParameter[] =>
  inputOrder(parameters).map((name) => saidOf(name, parameters.properties[name]!))

/** what stands in the way of some parameters, by the names they were given */
export interface ParameterProblem {
  readonly parameter: string
  readonly problem: string
}

/**
 * The parameters a formula is to have. One that is said just as it was told
 * stays as it is, down to what a model is never told of, such as its words in
 * another language.
 *
 * What is found here is what cannot be made of the words given at all. Whether
 * a formula can have them is the library's to say.
 */
export const parametersFrom = (
  given: readonly Parameter[],
  before?: InputSchema,
): { readonly parameters: InputSchema; readonly problems: readonly ParameterProblem[] } => {
  const names = given.map(({ name }) => name)
  const problems = given.flatMap((one, at) => {
    const others = (Object.keys(details) as Detail[]).filter(
      (detail) => one[detail] !== undefined && !DETAILS[one.type].includes(detail),
    )
    return [
      ...(names.indexOf(one.name) < at ? ['named-twice'] : []),
      ...others.map((detail) => `${detail}-of-no-use-for-${one.type}`),
    ].map((problem) => ({ parameter: one.name, problem }))
  })
  const properties: InputSchema['properties'] = Object.fromEntries(
    given.map((one) => {
      const { name, title, hint } = one
      const held =
        before && Object.hasOwn(before.properties, name) ? before.properties[name]! : undefined
      return [
        name,
        held && isDeepStrictEqual(saidOf(name, held), present(one))
          ? held
          : { ...schemaOf(one), title, ...(hint?.trim() ? { description: hint.trim() } : {}) },
      ]
    }),
  )
  return {
    parameters: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
      [INPUT_ORDER]: Object.keys(properties),
    },
    problems,
  }
}

/**
 * What the library says is wrong with some of them, by their names. It says it
 * of a place in the schema, which whoever gave them has never seen.
 */
export const parameterProblems = (
  names: readonly string[],
  issues: readonly { readonly path: string; readonly reason: string }[],
): readonly ParameterProblem[] =>
  issues.map(({ path, reason }) => {
    const parameter =
      names.find((name) => `${path}.`.startsWith(`properties.${name}.`)) ?? '(all of them)'
    const place = path.slice(`properties.${parameter}.`.length)
    if (reason === 'formula-name-invalid') {
      const what = place === '' ? 'its name' : `the value ${place.replace(/^enum\./, '')}`
      return { parameter, problem: `${what} has to be ${NAME}` }
    }
    return { parameter, problem: place === '' ? reason : `${place}: ${reason}` }
  })

/** what a change does to the parameters, by the names of them */
export const parameterChanges = (before: InputSchema, after: InputSchema) => {
  const [was, is] = [inputOrder(before), inputOrder(after)]
  return {
    changed: is.filter(
      (name) =>
        was.includes(name) && !isDeepStrictEqual(before.properties[name], after.properties[name]),
    ),
    added: is.filter((name) => !was.includes(name)),
    removed: was.filter((name) => !is.includes(name)),
  }
}
