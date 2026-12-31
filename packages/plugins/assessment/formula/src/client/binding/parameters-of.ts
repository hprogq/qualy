import { displayTitle, inputOrder, kindOf, type NormalizedInputSchema } from '@qualy/value-schema'

export interface ParameterName {
  readonly key: string
  readonly name: string
  readonly kind: ReturnType<typeof kindOf>
}

/** in the order their author wrote them, under the words the reader's language has for them */
export const parametersOf = (
  schema: NormalizedInputSchema,
  locale: string,
): readonly ParameterName[] =>
  inputOrder(schema).map((key) => {
    const own = schema.properties[key]!
    return { key, name: displayTitle(own, key, locale), kind: kindOf(own) }
  })
