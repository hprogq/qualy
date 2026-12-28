import { type Hints, type ProposedValue, SUBJECT, toneOf } from './hints.ts'
import type { BenchRow } from './rows.ts'
import * as m from '#messages'

// What hints say, in the words of the bench.

const BY: Readonly<Record<ProposedValue['by'][number]['kind'], () => string>> = {
  rule: m.bench_hintByRule,
  condition: m.bench_hintByPoints,
  method: m.bench_hintByPoints,
  clause: m.bench_hintByClauses,
  list: m.bench_hintByLists,
  entry: m.bench_hintByLists,
}

/** what a value was worked out by: each kind of it once, and the material where there is none */
export const proposedBy = (
  { by }: ProposedValue,
  listed: (names: readonly string[]) => string,
): string =>
  m.bench_hintBy({
    what:
      by.length === 0
        ? m.bench_hintByMaterial()
        : listed([...new Set(by.map(({ kind }) => BY[kind]()))]),
  })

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
