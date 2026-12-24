import { choiceLabel, kindOf, type AtomicSchema, type ChoiceSchema } from '@qualy/value-schema'

/**
 * A value a model gave, as whatever takes it spells it: a decimal in words, an
 * option by its value whether it was named by that or by its label. One that
 * is wrong either way stays as it was given, for whoever checks it to say so.
 */
export const takenAs = (schema: AtomicSchema, value: string | number | boolean): unknown => {
  const kind = kindOf(schema)
  if (kind === 'decimal') return typeof value === 'number' ? String(value) : value
  if (kind === 'integer') return /^-?\d{1,15}$/.test(String(value)) ? Number(value) : value
  if (kind !== 'choice' || typeof value !== 'string') return value
  const { enum: values } = schema as ChoiceSchema
  return values.includes(value)
    ? value
    : (values.find((one) => choiceLabel(schema as ChoiceSchema, one, '') === value) ?? value)
}
