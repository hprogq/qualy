import { useState } from 'react'
import { COLUMNS_MOST, namesIn } from '../../../dictionaries/columns.ts'
import type { ColumnKind, DictionaryColumn } from '../../api.ts'
import * as m from '#messages'

// The columns of a dictionary as somebody is changing them. They are a list
// that is only right as a whole - one of them has the names in it - so it is
// written down as a whole, and not a letter at a time.

export interface ColumnLine {
  /** what the line goes by while it is written, whether or not it is there yet */
  readonly id: string
  /** what its cells are kept under; missing for one that is new */
  readonly key?: string
  readonly name: string
  readonly kind: ColumnKind
  readonly role: DictionaryColumn['role']
  /** what may be chosen, as it is written: one after the other */
  readonly options: string
}

const lineOf = ({ key, name, kind, role, options }: DictionaryColumn): ColumnLine => ({
  id: key,
  key,
  name,
  kind,
  role,
  options: (options ?? []).join('、'),
})

export interface ColumnWish {
  readonly key?: string
  readonly name: string
  readonly kind: ColumnKind
  readonly role: DictionaryColumn['role']
  readonly options?: readonly string[]
}

const wishOf = ({ key, name, kind, role, options }: ColumnLine): ColumnWish => ({
  ...(key === undefined ? {} : { key }),
  name: name.trim(),
  kind,
  role,
  ...(kind === 'choice' && role === null ? { options: namesIn(options) } : {}),
})

export type ColumnProblem = 'no-name' | 'twice' | 'no-options'

const problemOf = (line: ColumnLine, lines: readonly ColumnLine[]): ColumnProblem | null => {
  const name = line.name.trim()
  if (name === '') return 'no-name'
  if (lines.some((other) => other.id !== line.id && other.name.trim() === name)) return 'twice'
  return line.kind === 'choice' && line.role === null && namesIn(line.options).length === 0
    ? 'no-options'
    : null
}

export interface ColumnsDraft {
  readonly lines: readonly ColumnLine[]
  readonly changed: boolean
  /** columns that are there and would not be any more */
  readonly gone: number
  readonly problems: ReadonlyMap<string, ColumnProblem>
  readonly full: boolean
  readonly put: (id: string, to: Partial<Omit<ColumnLine, 'id' | 'key'>>) => void
  readonly move: (from: number, to: number) => void
  readonly add: () => string
  readonly drop: (id: string) => void
  readonly reset: () => void
  readonly wishes: () => readonly ColumnWish[]
}

export const useColumnsDraft = (columns: readonly DictionaryColumn[]): ColumnsDraft => {
  const [written, setWritten] = useState<readonly ColumnLine[] | null>(null)
  const saved = columns.map(lineOf)
  const lines = written ?? saved
  const change = (to: (lines: readonly ColumnLine[]) => readonly ColumnLine[]) =>
    setWritten((before) => to(before ?? saved))
  const said = (some: readonly ColumnLine[]) => JSON.stringify(some.map(wishOf))
  const kept = new Set(lines.flatMap(({ key }) => (key === undefined ? [] : [key])))
  return {
    lines,
    changed: written !== null && said(written) !== said(saved),
    gone: saved.filter(({ key }) => !kept.has(key!)).length,
    problems: new Map(
      lines.flatMap((line) => {
        const problem = problemOf(line, lines)
        return problem === null ? [] : [[line.id, problem] as const]
      }),
    ),
    full: lines.length >= COLUMNS_MOST,
    put: (id, to) =>
      change((before) =>
        before.map((line) => {
          if (line.id === id) {
            const next = { ...line, ...to }
            // what something is called is words, and nothing else
            return next.role === null ? next : { ...next, kind: 'text' }
          }
          // the names stand in one column: another that takes them over leaves this one without
          return to.role === 'name' && line.role === 'name' ? { ...line, role: null } : line
        }),
      ),
    move: (from, to) =>
      change((before) => {
        const next = [...before]
        const [held] = next.splice(from, 1)
        if (held !== undefined) next.splice(to, 0, held)
        return next
      }),
    add: () => {
      const id = `new-${crypto.randomUUID()}`
      const names = new Set(lines.map(({ name }) => name))
      let number = lines.length + 1
      while (names.has(m.columns_new({ number }))) number += 1
      change((before) => [
        ...before,
        { id, name: m.columns_new({ number }), kind: 'text', role: null, options: '' },
      ])
      return id
    },
    drop: (id) => change((before) => before.filter((line) => line.id !== id)),
    reset: () => setWritten(null),
    wishes: () => lines.map(wishOf),
  }
}
