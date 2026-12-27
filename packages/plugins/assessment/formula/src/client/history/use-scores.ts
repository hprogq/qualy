import { useMemo } from 'react'
import { inputOrder, type NormalizedInputSchema } from '@qualy/value-schema'
import type { FormulaVersionDetail } from '../../api.ts'
import type { SavedContent } from '../draft/content.ts'
import { useCompilation, type Compilation } from '../language/use-compilation.ts'
import { amountOf, settled, useOutcomes, type Case } from '../language/use-outcomes.ts'
import type { LanguageState } from '../language/use-language.ts'
import { amountWords } from '../words/amount-words.ts'
import * as m from '#messages'

// Two states of a formula told the same things: what each makes of the
// examples of the later one, and where they do not come to the same.

/** a state of a formula; a publication brings the very program that scores by it */
export type Frozen = SavedContent & Partial<Pick<FormulaVersionDetail, 'program'>>

const EMPTY: NormalizedInputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {},
  required: [],
} as unknown as NormalizedInputSchema

const bytesOf = (base64: string): Uint8Array =>
  Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))

/** what a state comes to when it is compiled; null stands for none, which has nothing to say */
export const useFrozenCompilation = (
  language: LanguageState,
  state: Frozen | null,
): Compilation => {
  const held = state?.program
  const kept = useMemo(
    (): Compilation | null =>
      state === null || held === undefined
        ? null
        : {
            state: 'done',
            compiled: {
              source: state.source,
              parameters: state.parameters,
              problems: [],
              program: {
                source: state.source,
                parameters: state.parameters,
                language: language.id,
                program: bytesOf(held),
              },
            },
          },
    [state, held, language.id],
  )
  // a publication is not compiled again: it is what it was compiled to
  const compiled = useCompilation(
    language,
    kept === null ? (state?.source ?? '') : '',
    state?.parameters ?? EMPTY,
  )
  return kept ?? compiled
}

export interface ScoreRow {
  readonly key: string
  readonly name: string
  /** what each makes of it in words; null where it cannot be asked of that one */
  readonly before: string | null
  readonly after: string | null
  readonly moved: boolean
}

export interface Scores {
  readonly rows: readonly ScoreRow[]
  readonly moved: number
  /** some of it is still being worked out */
  readonly working: boolean
}

const told = (
  { input }: { readonly input: unknown },
  parameters: NormalizedInputSchema,
): Readonly<Record<string, unknown>> => {
  const values = (typeof input === 'object' && input !== null ? input : {}) as Readonly<
    Record<string, unknown>
  >
  return Object.fromEntries(
    inputOrder(parameters).flatMap((name) =>
      Object.hasOwn(values, name) ? [[name, values[name]] as const] : [],
    ),
  )
}

export const useScores = (
  language: LanguageState,
  before: Frozen | null,
  after: Frozen | null,
): Scores => {
  const examples = after?.examples
  const [was, now] = [before?.parameters ?? EMPTY, after?.parameters ?? EMPTY]
  const cases = useMemo(
    () => ({
      before: (examples ?? []).map((one, index): Case => ({
        key: String(index),
        // a parameter the earlier one knows nothing of is not told it
        input: told(one, was),
        expected: '',
      })),
      after: (examples ?? []).map((one, index): Case => ({
        key: String(index),
        input: told(one, now),
        expected: '',
      })),
    }),
    [examples, was, now],
  )
  const compiled = {
    before: useFrozenCompilation(language, before),
    after: useFrozenCompilation(language, after),
  }
  const tried = {
    before: useOutcomes(compiled.before, was, cases.before),
    after: useOutcomes(compiled.after, now, cases.after),
  }
  const words = (which: 'before' | 'after', key: string): string | null => {
    const outcome = tried[which].get(key)?.outcome ?? null
    const amount = amountOf(outcome)
    if (amount !== undefined) return amountWords(amount)
    return outcome?.outcome === 'refused'
      ? m.examples_refused()
      : outcome?.outcome === 'failed'
        ? m.examples_broke()
        : null
  }
  const rows = (examples ?? []).map(({ name }, index): ScoreRow => {
    const key = String(index)
    const [first, second] = [words('before', key), words('after', key)]
    return {
      key,
      name,
      before: first,
      after: second,
      moved: first !== null && second !== null && first !== second,
    }
  })
  return {
    rows,
    moved: rows.filter(({ moved }) => moved).length,
    working:
      [compiled.before, compiled.after].some(({ state }) => state === 'working') ||
      !settled(tried.before) ||
      !settled(tried.after),
  }
}
