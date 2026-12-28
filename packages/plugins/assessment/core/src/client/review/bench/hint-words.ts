import { type Hints, SUBJECT, toneOf } from './hints.ts'
import type { BenchRow } from './rows.ts'
import * as m from '#messages'

// What hints say, in the words of the bench.

/** what a value was proposed by */
export const proposedBy = (basisIds: readonly string[]): string =>
  basisIds.length === 0
    ? m.bench_hintByMaterial()
    : basisIds.every((id) => id === 'rule')
      ? m.bench_hintByRule()
      : m.bench_hintByBasis()

export interface Quote {
  readonly key: string
  readonly name: string
  readonly says: string
}

/** a sentence for each field where the material says something else */
export const quotesOf = (hints: Hints | null, rows: readonly BenchRow[]): readonly Quote[] =>
  hints === null
    ? []
    : [{ key: SUBJECT, name: m.queue_person() }, ...rows].flatMap(({ key, name }): Quote[] => {
        const hint = hints.field(key)
        if (hint === undefined || toneOf(hint.says) !== 'odd') return []
        const says = hint.found === null ? hint.note : m.bench_quoted({ name, words: hint.found })
        return says === null ? [] : [{ key, name, says }]
      })
