import {
  ENUM_LABELS,
  choiceLabel,
  displayTitle,
  type ChoiceSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import * as m from '#messages'

// What is wrong with a formula's parameters, and which one it is about.

/** every reason an author can meet, said as what to do about it */
export const parameterReasonWords = (reason: string): string => {
  switch (reason) {
    case 'formula-name-invalid':
    case 'parameter-name-invalid':
    case 'choice-value-invalid':
      return m.parameter_nameInvalid()
    case 'parameter-name-taken':
    case 'choice-duplicate':
      return m.parameter_nameTaken()
    case 'parameter-title-missing':
      return m.parameter_titleMissing()
    case 'parameter-title-duplicate':
      return m.parameter_titleDuplicate()
    case 'choice-label-missing':
      return m.parameter_labelMissing()
    case 'choice-label-duplicate':
      return m.parameter_labelDuplicate()
    case 'choice-empty':
      return m.parameter_optionsMissing()
    case 'choice-too-many':
      return m.parameter_optionsTooMany()
    case 'not-an-integer':
    case 'integer-bound-unsafe':
      return m.editor_fieldNotInteger()
    case 'not-a-decimal':
    case 'decimal-bound-not-lexical':
      return m.editor_fieldNotDecimal()
    case 'decimal-bound-exceeds-scale':
      return m.parameter_boundPlaces()
    case 'max-scale-invalid':
      return m.parameter_placesInvalid()
    case 'bounds-inverted':
      return m.parameter_boundsInverted()
    case 'date-window-empty':
      return m.parameter_datesInverted()
    case 'length-bound-invalid':
      return m.parameter_lengthInvalid()
    case 'annotation-too-long':
    case 'label-too-long':
      return m.parameter_wordsTooLong()
    case 'pattern-invalid':
      return m.parameter_patternInvalid()
    case 'pattern-too-large':
    case 'pattern-too-complex':
      return m.parameter_patternTooComplex()
    case 'too-many-parameters':
      return m.parameter_tooMany()
    case 'parameters-too-large':
      return m.parameter_tooLarge()
    default:
      return m.reason_other({ reason })
  }
}

/** the parameter an issue's path is about, by its name in the source; null for all of them */
export const parameterAt = (path: string): string | null =>
  /^properties\.([^.]+)/.exec(path)?.[1] ?? null

/** what the issue is about, by the names people see */
export const issueSubject = (
  path: string,
  parameters: NormalizedInputSchema,
  locale: string,
): string => {
  const name = parameterAt(path)
  if (name === null || !Object.hasOwn(parameters.properties, name)) return name ?? ''
  const schema = parameters.properties[name]!
  const option = path.startsWith(`properties.${name}.${ENUM_LABELS}.`)
    ? path.slice(`properties.${name}.${ENUM_LABELS}.`.length)
    : null
  return option === null
    ? displayTitle(schema, name, locale)
    : m.parameter_optionOf({
        parameter: displayTitle(schema, name, locale),
        option: choiceLabel(schema as ChoiceSchema, option, locale),
      })
}
