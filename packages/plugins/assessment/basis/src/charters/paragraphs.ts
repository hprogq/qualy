import { type ClauseDraft, clausesOf } from './clauses.ts'
import type { PageRow } from './db.ts'
import { type Placed, placesOf } from './places.ts'
import { cut } from '../structure/blocks.ts'
import { type SourceLine, tidied } from '../structure/lines.ts'
import { sourceOf } from './source.ts'

// What a file falls into by itself, whatever anybody has made of it since.

/** its lines as they are cut, and what they come to */
export const cutOf = (pages: readonly PageRow[]) => {
  // what a model copied it wrote as one writes it
  const copied = new Set(pages.flatMap(({ number, seen }) => (seen === null ? [] : [number])))
  const source: readonly SourceLine[] = sourceOf(pages).map((line) =>
    copied.has(line.page) ? line : { ...line, text: tidied(line.text) },
  )
  return { source, ...clausesOf(cut(source)) }
}

/** a paragraph of a file that has no number to refer to it by */
export interface Paragraph extends Placed {
  /** the line it begins with */
  readonly id: string
  readonly lines: readonly string[]
  readonly text: string
}

/** the paragraphs of a file nobody numbered, called by which of them each is */
export const paragraphsOf = (pages: readonly PageRow[]): readonly Paragraph[] => {
  const clauses = cutOf(pages).clauses.map((clause, at) => ({
    ...clause,
    id: clause.lines[0] ?? String(at),
    origin: 'file' as const,
  }))
  const places = placesOf(clauses)
  return clauses.flatMap(({ id, kind, label, body, lines }) =>
    kind === 'clause' && label === '' && body !== ''
      ? [{ id, lines, text: body, ...places.get(id)! }]
      : [],
  )
}

/** so much of a file has no number anybody could refer to it by, and is not little */
const LOOSE = 0.6
const LOOSE_LEAST = 300
/** as many passages under one heading are found by it no better than without */
const UNDER_ONE = 4

/**
 * Whether most of what a file says stands in passages nobody numbered, with
 * no headings to find them by. How long each is says nothing: talk is written
 * down in many short lines as often as in a few long ones.
 */
export const wantsTidying = (
  clauses: readonly Pick<ClauseDraft, 'kind' | 'label' | 'topic' | 'body'>[],
): boolean => {
  const lettersOf = (some: readonly Pick<ClauseDraft, 'body'>[]) =>
    some.reduce((sum, { body }) => sum + [...body].length, 0)
  const said = clauses.filter(({ kind, body }) => kind === 'clause' && body !== '')
  const loose = said.filter(({ label, body }) => label === '' && !body.startsWith('|'))
  const letters = lettersOf(loose)
  return (
    letters >= LOOSE_LEAST &&
    letters >= lettersOf(said) * LOOSE &&
    loose.length >= UNDER_ONE * (clauses.length - said.length)
  )
}
