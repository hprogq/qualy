import { isDeepStrictEqual } from 'node:util'
import { Schema as S } from 'effect'
import { boundedText, trimmedName } from '@qualy/api-kit/schema'
import { EXAMPLES_LIMIT, type FormulaExample } from '@qualy/plugin-assessment-formula/plugin'
import { canonicalDecimal, type InputSchema } from '@qualy/value-schema'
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

/** a try that some examples did not come through, as it was made and as it was answered */
export interface FailedTry {
  readonly examples: readonly {
    readonly name: string
    readonly input: Readonly<Record<string, unknown>>
    readonly expected: string
  }[]
  readonly report: readonly { readonly passed: boolean }[]
}
/** an example that failed and was then made to come to another amount, or left out */
export interface AlteredExample {
  readonly name: string
  readonly was: string
  readonly now: FormulaExample | null
}
/** a model may send a number for a text and the other way round */
const inputKey = (input: unknown) =>
  JSON.stringify(
    Object.entries(input ?? {})
      .map(([key, value]) => [key, String(value)])
      .toSorted(([one = ''], [other = '']) => (one < other ? -1 : one > other ? 1 : 0)),
  )
const amountOf = (expected: string) => canonicalDecimal(expected.trim()) ?? expected.trim()

/**
 * What was made of the examples that failed on the way to these.
 *
 * The amount may have been wrong, or it was turned to fit a formula that is.
 * A trial only finds that the two differ, and which of them is right nobody
 * can tell but somebody who knows the rule, so it has to come before them. An
 * example is the same one while the entry is the same, or else its name.
 */
export const alteredExamples = (
  tries: readonly FailedTry[],
  next: readonly FormulaExample[],
): readonly AlteredExample[] => {
  const failed = new Map<string, FailedTry['examples'][number]>()
  for (const { examples, report } of tries)
    for (const [at, example] of examples.entries()) {
      const key = inputKey(example.input)
      if (report[at]?.passed === false && !failed.has(key)) failed.set(key, example)
    }
  const altered = [...failed].flatMap(([key, { name, expected }]): AlteredExample[] => {
    const now =
      next.find(({ input }) => inputKey(input) === key) ??
      next.find((one) => one.name === name) ??
      null
    if (now && amountOf(now.expected) === amountOf(expected)) return []
    return [{ name: now?.name ?? name, was: expected, now }]
  })
  const placeOf = ({ now }: AlteredExample) => (now === null ? next.length : next.indexOf(now))
  return altered.toSorted((a, b) => placeOf(a) - placeOf(b))
}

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
