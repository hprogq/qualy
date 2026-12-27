import { useEffect, useRef, useState } from 'react'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import type { FormulaProblem, FormulaText, FormulaUses } from '../../language/index.ts'
import type { FormulaProgram } from './try-formula.ts'
import type { LanguageState } from './use-language.ts'
import { useServerTrial } from './use-server-trial.ts'

// What the compiler makes of a formula as it is written.
//
// It runs on this page, a moment after the last edit, and is only ever asked
// about one text at a time. Where it could not be had here, the server is asked
// to do the same. A text it has just been asked about is not asked
// about again, so taking an edit back takes back what followed from it.

export interface Compiled extends FormulaText {
  /** null when one of the problems is an error */
  readonly program: FormulaProgram | null
  readonly problems: readonly FormulaProblem[]
  /** where the source reads each parameter, from a language that can tell */
  readonly uses?: FormulaUses | undefined
}

export type Compilation =
  /** there is nothing written to compile */
  | { readonly state: 'blank' }
  | { readonly state: 'working' }
  | { readonly state: 'done'; readonly compiled: Compiled }
  /** no plugin of this release brings the language it is written in */
  | { readonly state: 'missing' }
  /** neither this page nor the server could compile it */
  | { readonly state: 'unavailable'; readonly retry: () => void }

/** as long as somebody pauses between two words */
const PAUSE_MS = 250
const REMEMBERED = 8

const same = (one: FormulaText, other: FormulaText): boolean =>
  one.source === other.source && one.parameters === other.parameters

export const useCompilation = (
  language: LanguageState,
  source: string,
  parameters: NormalizedInputSchema,
): Compilation => {
  const text: FormulaText = { source, parameters }
  // the latest answers, newest first; `null` where there was no compiler to ask
  const [answers, setAnswers] = useState<
    readonly { readonly of: FormulaText; readonly compiled: Compiled | null }[]
  >([])
  const [attempt, setAttempt] = useState(0)
  const answer = answers.find(({ of }) => same(of, text))
  const blank = source.trim() === ''
  const client = language.state === 'ready' ? language.client : null
  const { id } = language
  const askServer = useServerTrial()
  const known = answer !== undefined
  // the first text is compiled at once: nobody is typing yet
  const begun = useRef(false)
  useEffect(() => {
    if (client === null || blank || known) return
    let live = true
    const of: FormulaText = { source, parameters }
    const keep = (compiled: Compiled | null) => {
      if (!live) return
      setAnswers((now) => [{ of, compiled }, ...now].slice(0, REMEMBERED))
    }
    const timer = setTimeout(
      () => {
        begun.current = true
        client
          .compile(of)
          .then(
            ({ program, problems, uses }): Compiled => ({
              ...of,
              problems,
              uses,
              program: program === null ? null : { ...of, language: id, program },
            }),
            async (): Promise<Compiled> => {
              const { problems, outcomes } = await askServer({ ...of, language: id }, [])
              return {
                ...of,
                problems,
                program: outcomes === null ? null : { ...of, language: id, program: null },
              }
            },
          )
          .then(keep, () => keep(null))
      },
      begun.current ? PAUSE_MS : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [client, id, source, parameters, blank, known, attempt, askServer])

  if (language.state === 'missing') return { state: 'missing' }
  if (blank) return { state: 'blank' }
  if (language.state === 'unavailable') return language
  if (answer === undefined) return { state: 'working' }
  if (answer.compiled !== null) return { state: 'done', compiled: answer.compiled }
  return {
    state: 'unavailable',
    retry: () => {
      setAnswers((now) => now.filter(({ compiled }) => compiled !== null))
      setAttempt((count) => count + 1)
    },
  }
}

/** the program there is to run, which is none while the text is not a formula */
export const programOf = (compilation: Compilation): FormulaProgram | null =>
  compilation.state === 'done' ? compilation.compiled.program : null
