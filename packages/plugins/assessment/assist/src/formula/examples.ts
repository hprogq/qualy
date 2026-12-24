import { isDeepStrictEqual } from 'node:util'
import { Schema as S } from 'effect'
import { boundedText, trimmedName } from '@qualy/api-kit/schema'
import { EXAMPLES_LIMIT, type FormulaExample } from '@qualy/plugin-assessment-formula/plugin'
import type { InputSchema } from '@qualy/value-schema'
import { takenAs } from '../values.ts'

const Example = S.Struct({
  name: trimmedName(100),
  input: S.Record(S.String, S.Union([S.String, S.Boolean, S.Finite])).annotate({
    description: 'A value for every parameter, by its name. A decimal is a string, such as "1.5".',
  }),
  expected: boundedText(63)
    .check(S.isMinLength(1))
    .annotate({ description: 'The amount it has to come to, such as "3" or "0.75".' }),
})
type Example = typeof Example.Type

export const Examples = S.Array(Example).check(S.isMinLength(1), S.isMaxLength(EXAMPLES_LIMIT))

/** an example as a formula of these parameters is asked it */
export const examplesFrom = (
  parameters: InputSchema,
  given: readonly Example[],
): readonly (FormulaExample & { readonly input: Readonly<Record<string, S.Json>> })[] =>
  given.map(({ name, input, expected }) => ({
    name,
    input: Object.fromEntries(
      Object.entries(input).map(([key, value]) => [
        key,
        (Object.hasOwn(parameters.properties, key)
          ? takenAs(parameters.properties[key]!, value)
          : value) as S.Json,
      ]),
    ),
    expected: expected.trim(),
  }))

/** what becomes of one example: `was` and `now` are what it comes to, null where there is none */
export interface ExampleChange {
  readonly kind: 'changed' | 'added' | 'removed'
  readonly name: string
  readonly was: string | null
  readonly now: string | null
}

/** what becomes of the examples; one is the same as before if it goes by the same name */
export const exampleChanges = (
  base: readonly FormulaExample[],
  next: readonly FormulaExample[],
): readonly ExampleChange[] => {
  const left = [...base]
  const kept = next.flatMap(({ name, input, expected }): ExampleChange[] => {
    const at = left.findIndex((one) => one.name === name)
    const [was] = at < 0 ? [] : left.splice(at, 1)
    if (was === undefined) return [{ kind: 'added', name, was: null, now: expected }]
    const same = isDeepStrictEqual(was.input, input) && was.expected.trim() === expected
    return same ? [] : [{ kind: 'changed', name, was: was.expected, now: expected }]
  })
  const gone = left.map(({ name, expected }): ExampleChange => ({
    kind: 'removed',
    name,
    was: expected,
    now: null,
  }))
  return [...kept, ...gone]
}
