import type { NormalizedInputSchema } from '@qualy/value-schema'
import type { FormulaExample } from '../../examples.ts'
import * as m from '#messages'

// What the editor holds of a formula: its source, its parameters and its
// examples, saved or not.

export interface DraftExample {
  /** this page's own, for its row, its form and what became of it */
  readonly key: string
  readonly name: string
  /** as far as it is filled in; what does not read as a value is kept as it was typed */
  readonly input: Readonly<Record<string, unknown>>
  /** empty while its author has not said */
  readonly expected: string
}

export interface DraftContent {
  readonly source: string
  readonly parameters: NormalizedInputSchema
  readonly examples: readonly DraftExample[]
}

/** the same as it travels and is kept */
export interface SavedContent {
  readonly source: string
  readonly parameters: NormalizedInputSchema
  readonly examples: readonly FormulaExample[]
}

/** a page reached without a secure connection has no `randomUUID` */
export const newKey = (): string =>
  'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)

const inputOf = (input: unknown): Readonly<Record<string, unknown>> =>
  typeof input === 'object' && input !== null && !Array.isArray(input)
    ? (input as Readonly<Record<string, unknown>>)
    : {}

export const draftExample = ({ name, input, expected }: FormulaExample): DraftExample => ({
  key: newKey(),
  name,
  input: inputOf(input),
  expected,
})

export const contentOf = ({ source, parameters, examples }: SavedContent): DraftContent => ({
  source,
  parameters,
  examples: examples.map(draftExample),
})

/** what an example goes by: the name it was given, or its place among the others */
export const exampleName = ({ name }: Pick<DraftExample, 'name'>, index: number): string =>
  name.trim() === '' ? m.examples_nameDefault({ number: index + 1 }) : name.trim()

export const savedForm = ({ source, parameters, examples }: DraftContent): SavedContent => ({
  source,
  parameters,
  examples: examples.map((example, index) => ({
    name: exampleName(example, index),
    input: example.input,
    expected: example.expected,
  })),
})

export const isBlank = (source: string): boolean => source.trim() === ''

/** JSON with every object's keys in one order: a database does not keep the one they had */
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held).sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0)),
        )
      : held,
  )

/**
 * A short mark of a content, equal for equal contents. Telling two drafts
 * apart is all it is for: a collision costs a warning that the draft moved.
 */
export const contentMark = ({ source, parameters, examples }: SavedContent): string =>
  textMark(canonicalJson([source, parameters, examples]))

export const textMark = (text: string): string => {
  // two 32-bit multiplicative hashes over the UTF-16 units, 53 bits together
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index)
    h1 = Math.imul(h1 ^ unit, 2654435761)
    h2 = Math.imul(h2 ^ unit, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** the examples of something frozen go by their place, which does not change */
export const frozenExamples = ({
  examples,
}: {
  readonly examples: readonly FormulaExample[]
}): readonly DraftExample[] =>
  examples.map((example, index) => ({ ...draftExample(example), key: String(index) }))
