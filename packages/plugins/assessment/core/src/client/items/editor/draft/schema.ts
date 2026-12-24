import {
  type AtomicKind,
  type AtomicSchema,
  choiceLabel,
  type ChoiceSchema,
  DATE_MAXIMUM,
  DATE_MINIMUM,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  displayDescription,
  displayTitle,
  IN_MATERIAL_RANGE,
  kindOf,
  MAX_SCALE,
} from '@qualy/value-schema'
import {
  blankField,
  type Contract,
  type FieldDraft,
  type FieldType,
  own,
  type RecognitionDraft,
  said,
} from './shape.ts'

// What a value of a question may be: the schema a field asks by and a field
// for a schema, what a determination admits of its parameter, and the words
// a parameter goes by.

/**
 * One field's type as a value schema, mirroring the driver's own reading so
 * the editor can prove a binding before the server does.
 */
export const fieldSchemaOf = (field: FieldDraft): AtomicSchema | null => {
  const words = {
    title: field.label,
    ...(field.description.trim() === '' ? {} : { description: field.description.trim() }),
  }
  switch (field.type) {
    case 'text': {
      const shortest = Math.max(Number(field.minLength) || 0, field.required ? 1 : 0)
      return {
        type: 'string',
        ...(shortest > 0 ? { minLength: shortest } : {}),
        ...(field.maxLength.trim() === '' ? {} : { maxLength: Number(field.maxLength) }),
        ...(field.pattern.trim() === '' ? {} : { pattern: field.pattern.trim() }),
        ...words,
      }
    }
    case 'integer':
      return {
        type: 'integer',
        minimum: field.min.trim() === '' ? Number.MIN_SAFE_INTEGER : Number(field.min),
        maximum: field.max.trim() === '' ? Number.MAX_SAFE_INTEGER : Number(field.max),
        ...words,
      }
    case 'decimal':
      return {
        type: 'string',
        format: 'qualy-decimal',
        [MAX_SCALE]: Number(field.maxScale) >= 0 ? Number(field.maxScale) : 2,
        ...(field.min.trim() === '' ? {} : { [DECIMAL_MINIMUM]: field.min.trim() }),
        ...(field.max.trim() === '' ? {} : { [DECIMAL_MAXIMUM]: field.max.trim() }),
        ...words,
      }
    case 'choice': {
      const offered = field.options.filter((option) => option.enabled)
      return {
        type: 'string',
        enum: offered.map((option) => option.value),
        'x-qualy-enumLabels': Object.fromEntries(offered.map((one) => [one.value, one.label])),
        ...words,
      }
    }
    case 'boolean':
      return { type: 'boolean', ...words }
    case 'date':
      return { type: 'string', format: 'date', ...words }
    case 'attachment':
      return null
  }
}

/** the field kind a schema kind is filed as */
export const fieldTypeOf = (kind: AtomicKind): FieldType => kind

/** the bounds the arithmetic itself admits for one parameter */
export const parameterSchemaOf = (
  contract: Contract | null,
  parameter: string,
): AtomicSchema | undefined =>
  contract === null ? undefined : own(contract.inputSchema.properties, parameter)

/** what a determination admits: its narrowing, else exactly its parameter */
export const admittedSchemaOf = (
  recognition: RecognitionDraft | undefined,
  parameter: AtomicSchema,
): AtomicSchema => recognition?.refinement ?? parameter

/** as long as an option's name may be */
const OPTION_ID_MOST = 63

/**
 * What the options lent to a field are called: as the field calls them
 * already, for a value lent by the arithmetic does not make an option a
 * different option, and one it has not had by the value it is born with.
 * Nothing is made up here, so a composition says the same thing however
 * often it is read.
 */
const namedAsIn = (field: FieldDraft) => {
  const taken = new Set(field.options.map((one) => one.id))
  return (value: string): string => {
    const had = field.options.find((one) => one.value === value)
    if (had !== undefined) return had.id
    let id = value.length <= OPTION_ID_MOST ? value : 'option'
    for (let n = 2; taken.has(id); n++) id = `option-${n}`
    taken.add(id)
    return id
  }
}

/**
 * A field shaped to carry a determination: the type and bounds of what is
 * admitted, and for a choice, options wearing the arithmetic's own values.
 */
export const fieldFromSchema = (
  schema: AtomicSchema,
  base: FieldDraft,
  locale: string,
): FieldDraft => {
  const kind = kindOf(schema)
  const next: FieldDraft = {
    ...blankField(fieldTypeOf(kind), base.key),
    ...base,
    type: fieldTypeOf(kind),
  }
  const bounds = schema as {
    minimum?: unknown
    maximum?: unknown
    minLength?: unknown
    maxLength?: unknown
    pattern?: unknown
    [MAX_SCALE]?: unknown
    [DECIMAL_MINIMUM]?: unknown
    [DECIMAL_MAXIMUM]?: unknown
  }
  switch (kind) {
    case 'text':
      return {
        ...next,
        minLength: said(bounds.minLength),
        maxLength: said(bounds.maxLength),
        pattern: said(bounds.pattern),
      }
    case 'integer':
      return { ...next, min: said(bounds.minimum), max: said(bounds.maximum) }
    case 'decimal':
      return {
        ...next,
        maxScale: said(bounds[MAX_SCALE]) === '' ? '2' : said(bounds[MAX_SCALE]),
        min: said(bounds[DECIMAL_MINIMUM]),
        max: said(bounds[DECIMAL_MAXIMUM]),
      }
    case 'choice': {
      const choice = schema as ChoiceSchema
      const named = namedAsIn(base)
      return {
        ...next,
        options: choice.enum.map((value) => ({
          id: named(value),
          value,
          label: choiceLabel(choice, value, locale),
          enabled: true,
        })),
      }
    }
    case 'boolean':
    case 'date':
      return next
  }
}

/**
 * The narrowing a determination carries, said as a schema: what the
 * parameter admits with the bounds a person set on top. Null when nothing
 * was narrowed and nothing was said, which is "exactly the parameter".
 */
export const refinementOf = (
  parameter: AtomicSchema,
  narrowing: {
    readonly min?: string
    readonly max?: string
    readonly minLength?: string
    readonly maxLength?: string
    readonly options?: readonly { value: string; label: string; enabled: boolean }[]
    /** date only: whether the round's material window binds it */
    readonly inMaterialRange?: boolean
  },
  description: string,
): AtomicSchema | null => {
  const kind = kindOf(parameter)
  const words = description.trim() === '' ? {} : { description: description.trim() }
  const body = ((): AtomicSchema | null => {
    switch (kind) {
      case 'integer': {
        const source = parameter as { minimum: number; maximum: number }
        const min =
          narrowing.min?.trim() === '' || narrowing.min === undefined
            ? source.minimum
            : Number(narrowing.min)
        const max =
          narrowing.max?.trim() === '' || narrowing.max === undefined
            ? source.maximum
            : Number(narrowing.max)
        if (min === source.minimum && max === source.maximum) return null
        return { type: 'integer', minimum: min, maximum: max }
      }
      case 'decimal': {
        const source = parameter as {
          [MAX_SCALE]: number
          [DECIMAL_MINIMUM]?: string
          [DECIMAL_MAXIMUM]?: string
        }
        const min =
          narrowing.min?.trim() === '' || narrowing.min === undefined
            ? source[DECIMAL_MINIMUM]
            : narrowing.min.trim()
        const max =
          narrowing.max?.trim() === '' || narrowing.max === undefined
            ? source[DECIMAL_MAXIMUM]
            : narrowing.max.trim()
        if (min === source[DECIMAL_MINIMUM] && max === source[DECIMAL_MAXIMUM]) return null
        return {
          type: 'string',
          format: 'qualy-decimal',
          [MAX_SCALE]: source[MAX_SCALE],
          ...(min === undefined ? {} : { [DECIMAL_MINIMUM]: min }),
          ...(max === undefined ? {} : { [DECIMAL_MAXIMUM]: max }),
        }
      }
      case 'text': {
        const source = parameter as { minLength?: number; maxLength?: number; pattern?: string }
        const min =
          narrowing.minLength?.trim() === '' || narrowing.minLength === undefined
            ? source.minLength
            : Number(narrowing.minLength)
        const max =
          narrowing.maxLength?.trim() === '' || narrowing.maxLength === undefined
            ? source.maxLength
            : Number(narrowing.maxLength)
        if (min === source.minLength && max === source.maxLength) return null
        return {
          type: 'string',
          ...(min === undefined ? {} : { minLength: min }),
          ...(max === undefined ? {} : { maxLength: max }),
          ...(source.pattern === undefined ? {} : { pattern: source.pattern }),
        }
      }
      case 'choice': {
        const source = parameter as ChoiceSchema
        const options = narrowing.options ?? []
        const kept = options.filter((one) => one.enabled)
        const labelsMoved = options.some((one) => one.label !== choiceLabel(source, one.value, ''))
        if (kept.length === source.enum.length && !labelsMoved) return null
        return {
          type: 'string',
          enum: kept.map((one) => one.value),
          'x-qualy-enumLabels': Object.fromEntries(kept.map((one) => [one.value, one.label])),
        }
      }
      case 'date': {
        const source = parameter as {
          [DATE_MINIMUM]?: string
          [DATE_MAXIMUM]?: string
          [IN_MATERIAL_RANGE]?: boolean
        }
        const min =
          narrowing.min?.trim() === '' || narrowing.min === undefined
            ? undefined
            : narrowing.min.trim()
        const max =
          narrowing.max?.trim() === '' || narrowing.max === undefined
            ? undefined
            : narrowing.max.trim()
        const bound = narrowing.inMaterialRange ?? source[IN_MATERIAL_RANGE] === true
        if (min === undefined && max === undefined && !bound) return null
        return {
          type: 'string',
          format: 'date',
          ...(min === undefined ? {} : { [DATE_MINIMUM]: min }),
          ...(max === undefined ? {} : { [DATE_MAXIMUM]: max }),
          ...(bound ? { [IN_MATERIAL_RANGE]: true } : {}),
        }
      }
      case 'boolean':
        return null
    }
  })()
  if (body === null) return description.trim() === '' ? null : { ...parameter, ...words }
  return { ...body, ...words }
}

/**
 * The words under a determination, carried on its narrowing's annotation
 * layer: a narrowing keeps them beside its bounds, and a determination that
 * narrows nothing carries them on a copy of the parameter itself.
 */
export const describedRefinement = (
  parameter: AtomicSchema,
  refinement: AtomicSchema | null,
  description: string,
): AtomicSchema | null => {
  const words = description.trim()
  if (refinement === null) return words === '' ? null : { ...parameter, description: words }
  const { description: _dropped, ...body } = refinement as AtomicSchema & { description?: string }
  const bare = body as AtomicSchema
  if (words === '' && JSON.stringify(bare) === JSON.stringify(parameter)) return null
  return words === '' ? bare : { ...bare, description: words }
}

/** a size in megabytes as the whole number of bytes the api takes */
export const bytesOf = (megabytes: string): number =>
  Math.round(Number(megabytes.trim()) * 1024 * 1024)

/**
 * Whether a file field's two limits are ones the api takes: a whole count of
 * at least one, and a size, when there is one, of at least a byte. Read
 * here, beside the field, rather than as a refusal of the whole form.
 */
export const attachmentLimitsHold = (field: FieldDraft): boolean => {
  const count = field.maxCount.trim()
  const size = field.maxSizeMb.trim()
  return (
    /^\d+$/.test(count) &&
    Number(count) >= 1 &&
    Number.isSafeInteger(Number(count)) &&
    (size === '' || (Number.isFinite(Number(size)) && bytesOf(size) >= 1))
  )
}

/** the words a parameter goes by, for a row or a panel title */
export const parameterTitle = (
  contract: Contract | null,
  parameter: string,
  locale: string,
): string => {
  const schema = parameterSchemaOf(contract, parameter)
  return schema === undefined ? parameter : displayTitle(schema, parameter, locale)
}

export const parameterDescription = (
  contract: Contract | null,
  parameter: string,
  locale: string,
): string | undefined => {
  const schema = parameterSchemaOf(contract, parameter)
  return schema === undefined ? undefined : displayDescription(schema, locale)
}

/** a fresh determination for one parameter, named after it */
export const freshRecognition = (
  contract: Contract | null,
  parameter: string,
  locale: string,
): RecognitionDraft => ({
  id: null,
  label: parameterTitle(contract, parameter, locale),
  description: parameterDescription(contract, parameter, locale) ?? '',
  refinement: null,
  fieldId: null,
})
