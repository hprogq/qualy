import { useEffect, useMemo, useState } from 'react'
import { canonicalDecimal } from '@qualy/value-schema'
import { exampleProblems, passes, type ExampleOutcome, type ExampleReport } from '../../examples.ts'
import { canonicalJson } from '../draft/content.ts'
import { tryFormula, type FormulaProgram } from './try-formula.ts'
import type { Compilation } from './use-compilation.ts'
import { useServerTrial } from './use-server-trial.ts'

// What a formula makes of its examples, kept up with both by itself.
//
// Every program is run on every example once, and an answer belongs to that
// pair. While the next one is worked out, the last stays where it was: a table
// that empties itself at every key press cannot be read.

export interface Case {
  readonly key: string
  readonly input: unknown
  /** empty where nobody said yet what it should come to */
  readonly expected: string
}

export type Verdict =
  | 'passed'
  | 'failed'
  /** it answered, and nobody said what it should */
  | 'unexpected'
  /** the example is not one for these parameters, or expects no amount */
  | 'fix'
  | 'working'
  /** there is no program to run it */
  | 'not-run'

export interface Tried {
  readonly verdict: Verdict
  /** what it came to, now or a moment ago; null while nothing has */
  readonly outcome: ExampleOutcome | null
  /** it is about the formula and the example as they stand */
  readonly fresh: boolean
}

const caseOf = ({ input, expected }: Case): string => canonicalJson([input, expected])

export const verdictOf = (expected: string, outcome: ExampleOutcome): Verdict => {
  switch (outcome.outcome) {
    case 'amount':
      return expected === '' ? 'unexpected' : passes(expected, outcome) ? 'passed' : 'failed'
    case 'refused':
    case 'failed':
      return 'failed'
    case 'invalid':
      return 'fix'
    case 'not-run':
      return 'not-run'
  }
}

/** the amount as it is spelled everywhere, so that `2.0` reads as the `2` it is held against */
export const amountOf = (outcome: ExampleOutcome | null): string | undefined =>
  outcome?.outcome === 'amount' ? (canonicalDecimal(outcome.amount) ?? outcome.amount) : undefined

export const useOutcomes = (
  compilation: Compilation,
  parameters: Parameters<typeof exampleProblems>[0],
  cases: readonly Case[],
): ReadonlyMap<string, Tried> => {
  const program = compilation.state === 'done' ? compilation.compiled.program : null
  const askServer = useServerTrial()
  const [answers, setAnswers] = useState<{
    readonly program: FormulaProgram | null
    /** by what was asked */
    readonly of: ReadonlyMap<string, ExampleOutcome>
    /** the last there was of each example, by its key */
    readonly last: ReadonlyMap<string, { readonly expected: string; readonly was: ExampleOutcome }>
  }>({ program: null, of: new Map(), last: new Map() })

  const asked = useMemo(
    () =>
      cases.map((one) => ({
        ...one,
        case: caseOf(one),
        problems: exampleProblems(parameters, {
          input: one.input,
          ...(one.expected === '' ? {} : { expected: one.expected }),
        }),
      })),
    [cases, parameters],
  )
  const wanted = asked.filter(
    (one) =>
      one.problems.length === 0 && !(answers.program === program && answers.of.has(one.case)),
  )
  const wantedKey = wanted.map((one) => one.case).join('\n')

  useEffect(() => {
    if (program === null || wanted.length === 0) return
    let live = true
    const keep = (outcomes: readonly ExampleOutcome[]) => {
      if (!live) return
      setAnswers((now) => {
        const of = new Map(now.program === program ? now.of : [])
        const last = new Map(now.last)
        wanted.forEach((one, index) => {
          of.set(one.case, outcomes[index]!)
          last.set(one.key, { expected: one.expected, was: outcomes[index]! })
        })
        return { program, of, last }
      })
    }
    tryFormula(
      program,
      wanted.map(({ input, expected }) => ({ input, ...(expected === '' ? {} : { expected }) })),
      askServer,
    ).then(keep, () => keep(wanted.map(() => ({ outcome: 'not-run' }))))
    return () => {
      live = false
    }
    // `wanted` is another list every time; what it asks is not
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program, wantedKey])

  return useMemo(
    () =>
      new Map(
        asked.map((one): [string, Tried] => {
          if (one.problems.length > 0) {
            return [
              one.key,
              {
                verdict: 'fix',
                outcome: { outcome: 'invalid', problems: one.problems },
                fresh: true,
              },
            ]
          }
          const now = answers.program === program ? answers.of.get(one.case) : undefined
          if (program !== null && now !== undefined) {
            return [one.key, { verdict: verdictOf(one.expected, now), outcome: now, fresh: true }]
          }
          // only what is still being worked out may show what was
          if (program === null && compilation.state !== 'working') {
            return [one.key, { verdict: 'not-run', outcome: null, fresh: true }]
          }
          const before = answers.last.get(one.key)
          return [
            one.key,
            before === undefined
              ? { verdict: 'working', outcome: null, fresh: false }
              : {
                  verdict: verdictOf(before.expected, before.was),
                  outcome: before.was,
                  fresh: false,
                },
          ]
        }),
      ),
    [asked, answers, program, compilation.state],
  )
}

/** whether everything shown of the examples is about the formula as it stands */
export const settled = (tried: ReadonlyMap<string, Tried>): boolean =>
  [...tried.values()].every(({ fresh }) => fresh)

/**
 * What a refused publication made of the examples, where that is not what this
 * page makes of them: how long one takes is for the server to say.
 */
export const withReport = (
  tried: ReadonlyMap<string, Tried>,
  examples: readonly { readonly key: string }[],
  report: readonly ExampleReport[] | null,
): ReadonlyMap<string, Tried> => {
  if (report === null || report.length !== examples.length) return tried
  return new Map(
    examples.map(({ key }, index): [string, Tried] => {
      const said = report[index]!
      const here = tried.get(key)
      const refused = said.outcome === 'failed' && here?.verdict === 'passed'
      return [
        key,
        refused || here === undefined ? { verdict: 'failed', outcome: said, fresh: true } : here,
      ]
    }),
  )
}
