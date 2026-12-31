import { Schema as S } from 'effect'

// What is on the assistant's card about a formula: worked out by the server
// when the change was submitted, drawn by this package's own component.

/** how many of a kind are named on a card before the rest are only counted */
export const NAMED = 3

/**
 * An example and what it comes to. `was` is there where a trial had not come
 * to it and it was changed after that: what it said before. One that was left
 * out instead comes to nothing any more.
 */
const Listed = S.Struct({
  name: S.String,
  was: S.optionalKey(S.String),
  expected: S.NullOr(S.String),
})

/** as many lines of a source as a card shows; a longer text is read on the formula's page */
export const CODE_MOST = 28
/**
 * The source a card is about, or as much of it as a change touches: each
 * stretch of lines apart from the next.
 */
const Code = S.Struct({
  /** what it is written in, for the page to colour it by */
  language: S.String,
  parts: S.Array(
    S.Array(S.Struct({ kind: S.Literals(['same', 'added', 'removed']), text: S.String })),
  ),
})
export type Code = typeof Code.Type

/** a parameter by the name people know it by, and what may be given for it */
export const ParameterFacts = S.Struct({
  name: S.String,
  type: S.Literals(['text', 'integer', 'decimal', 'date', 'choice', 'boolean']),
  least: S.optionalKey(S.Finite),
  most: S.optionalKey(S.Finite),
  options: S.optionalKey(S.Array(S.String)),
})
export type ParameterFacts = typeof ParameterFacts.Type

/** what a formula is, for somebody who does not read its source */
const inFull = {
  /** what somebody fills in for one entry, in the words people know it by */
  inputs: S.Array(S.String),
  moreInputs: S.Int,
  /** all of them came out as expected, or there would be no card */
  passed: S.Int,
  /** those with a `was` first: they are what somebody has to look at */
  examples: S.Array(Listed),
  /** and how many there was no room for */
  more: S.optionalKey(S.Int),
}
const Created = S.Struct({ kind: S.Literal('create'), code: S.optionalKey(Code), ...inFull })
const Published = S.Struct({
  kind: S.Literal('publish'),
  /** how many times it will then have been published */
  version: S.Int,
  name: S.String,
  notes: S.NullOr(S.String),
  ...inFull,
})
const counts = S.Struct({ changed: S.Int, added: S.Int, removed: S.Int })
const Changed = S.Struct({
  kind: S.Literal('change'),
  /** lines of the source; null where there are too many to compare */
  lines: S.NullOr(S.Struct({ added: S.Int, removed: S.Int })),
  /** those lines, where they are few enough to be read on a card */
  code: S.optionalKey(Code),
  parameters: counts,
  /** the parameters those counts are of */
  named: S.optionalKey(
    S.Struct({
      changed: S.Array(ParameterFacts),
      added: S.Array(ParameterFacts),
      removed: S.Array(ParameterFacts),
    }),
  ),
  passed: S.Int,
  examples: counts,
  /** what each comes to, `was` in the draft it changes; those a trial had not come to are apart */
  shown: S.Array(S.Struct({ name: S.String, was: S.NullOr(S.String), now: S.NullOr(S.String) })),
  altered: S.optionalKey(S.Array(Listed)),
  more: S.optionalKey(S.Int),
})
export const FormulaCard = S.Union([Created, Changed, Published])
export type FormulaCard = typeof FormulaCard.Type

/** a formula as the library keeps it, whoever reads it there again */
const Whole = S.Struct({
  source: S.String,
  parameters: S.Record(S.String, S.Json),
  examples: S.Array(
    S.Struct({ name: S.String, input: S.Record(S.String, S.Json), expected: S.String }),
  ),
})

/** a change in full, for the formula's own page to be read over in */
export const FormulaChange = S.Struct({
  /** what it does, in the words of whoever proposed it */
  summary: S.optionalKey(S.String),
  baseRevision: S.Int,
  base: Whole,
  formula: Whole,
})
export type FormulaChange = typeof FormulaChange.Type
